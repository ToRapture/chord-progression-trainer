import React, { useState, useCallback, useEffect, useRef } from "react";
import * as Tonal from "tonal";
import { MusicalKey, Mode } from "../../core/harmony/types";
import { SUPPORTED_KEYS, keyId, keyLabel } from "../../core/harmony/keys";
import { InstrumentPresetId } from "../../core/instruments/types";
import * as toneEngine from "../../core/playback/toneEngine";
import { ScheduledNote } from "../../core/playback/synthEngine";
import {
  EAR_CATEGORY_LABELS,
  EAR_TRAINING_CATALOG,
  EarExercise,
  EarExerciseCategory,
  EarExerciseKind,
  generateEarExercise,
  gradeDegreeSequence,
} from "../../core/earTraining/index";
import {
  DegreeSequenceStrip,
  MiniPianoKeyboard,
  SolfegePad,
} from "./InteractiveInputs";

interface EarStudioPageProps {
  presetId: InstrumentPresetId;
  onPresetIdChange: (presetId: InstrumentPresetId) => void;
  onJumpToTrainerTexture: () => void;
}

type StemMix = "all" | "melody" | "chords" | "bass";

export function EarStudioPage({
  presetId,
  onPresetIdChange,
  onJumpToTrainerTexture,
}: EarStudioPageProps) {
  const [category, setCategory] = useState<EarExerciseCategory>("tonality");
  const [kind, setKind] = useState<EarExerciseKind>("scale_degree");
  const [mode, setMode] = useState<Mode>("major");
  const [selectedKey, setSelectedKey] = useState<MusicalKey>(SUPPORTED_KEYS[0]!);
  const [difficulty, setDifficulty] = useState<number>(2);
  const [speed, setSpeed] = useState<number>(1.0);
  const [submode, setSubmode] = useState<"mixed" | "find_tonic" | "cadence">("mixed");

  const [droneEnabled, setDroneEnabled] = useState<boolean>(true);
  const [stemMix, setStemMix] = useState<StemMix>("all");
  const [arpeggioMode, setArpeggioMode] = useState<boolean>(false);

  const [exercise, setExercise] = useState<EarExercise | null>(null);
  const [selectedChoiceId, setSelectedChoiceId] = useState<string | null>(null);
  const [enteredDegrees, setEnteredDegrees] = useState<string[]>([]);
  const [selectedPitchClass, setSelectedPitchClass] = useState<string | null>(null);

  const [submitted, setSubmitted] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ correct: boolean; message: string } | null>(null);
  const [score, setScore] = useState<{ correct: number; total: number }>({ correct: 0, total: 0 });
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  const timerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    toneEngine.setSynthPreset(presetId);
  }, [presetId]);

  useEffect(() => {
    return () => {
      clearTimer();
      toneEngine.stop();
    };
  }, [clearTimer]);

  const keysForMode = SUPPORTED_KEYS.filter((k) => k.mode === mode);

  const handleModeChange = (newMode: Mode) => {
    setMode(newMode);
    const first = SUPPORTED_KEYS.find((k) => k.mode === newMode) ?? SUPPORTED_KEYS[0]!;
    setSelectedKey(first);
  };

  const handleCategoryChange = (cat: EarExerciseCategory) => {
    setCategory(cat);
    const firstInCat = EAR_TRAINING_CATALOG.find((e) => e.category === cat);
    if (firstInCat) {
      setKind(firstInCat.kind);
      setExercise(null);
      setFeedback(null);
      setSubmitted(false);
    }
  };

  const handleKindChange = (newKind: EarExerciseKind) => {
    setKind(newKind);
    setExercise(null);
    setFeedback(null);
    setSubmitted(false);
    toneEngine.stop();
    setIsPlaying(false);
  };

  const playNotesWithOptions = useCallback(
    async (
      notes: ScheduledNote[],
      opts?: { drone?: number[]; mutedTracks?: Set<string> }
    ) => {
      if (notes.length === 0) return;
      clearTimer();
      toneEngine.setSynthPreset(presetId);
      setIsPlaying(true);

      if (opts?.drone && opts.drone.length > 0 && droneEnabled) {
        await toneEngine.startDrone(opts.drone, 0.24);
      } else {
        toneEngine.stopDrone();
      }

      await toneEngine.playScheduledNotes(notes, {
        mutedTracks: opts?.mutedTracks,
        speed,
      });

      const maxEnd = Math.max(...notes.map((n) => (n.time + n.duration) / speed));
      timerRef.current = window.setTimeout(() => {
        toneEngine.stopDrone();
        setIsPlaying(false);
        timerRef.current = null;
      }, maxEnd * 1000 + 220);
    },
    [clearTimer, droneEnabled, presetId, speed]
  );

  const getMutedTracks = useCallback((): Set<string> | undefined => {
    if (!exercise?.supportsStems || stemMix === "all") return undefined;
    const all = ["melody", "chords", "bass"];
    return new Set(all.filter((t) => t !== stemMix));
  }, [exercise, stemMix]);

  const handleGenerate = useCallback(() => {
    clearTimer();
    toneEngine.stop();
    setIsPlaying(false);
    setSubmitted(false);
    setFeedback(null);
    setSelectedChoiceId(null);
    setEnteredDegrees([]);
    setSelectedPitchClass(null);
    setStemMix("all");

    const keyToUse: MusicalKey = { tonic: selectedKey.tonic, mode };
    const ex = generateEarExercise(kind, {
      key: keyToUse,
      difficulty,
      submode,
    });
    setExercise(ex);
  }, [clearTimer, difficulty, kind, mode, selectedKey.tonic, submode]);

  const handlePlayExercise = useCallback(async () => {
    if (!exercise) return;
    const notesToPlay =
      exercise.supportsArpeggio && arpeggioMode && exercise.arpeggioNotes
        ? exercise.arpeggioNotes
        : exercise.supportsArpeggio && !arpeggioMode && exercise.blockNotes
        ? exercise.blockNotes
        : exercise.notes;

    await playNotesWithOptions(notesToPlay, {
      drone: exercise.droneNotes,
      mutedTracks: getMutedTracks(),
    });
  }, [arpeggioMode, exercise, getMutedTracks, playNotesWithOptions]);

  const handlePlayReference = useCallback(async () => {
    if (!exercise?.referenceNotes) return;
    await playNotesWithOptions(exercise.referenceNotes);
  }, [exercise, playNotesWithOptions]);

  const handleStop = useCallback(() => {
    clearTimer();
    toneEngine.stop();
    setIsPlaying(false);
  }, [clearTimer]);

  const canSubmit = (() => {
    if (!exercise || submitted) return false;
    if (exercise.inputMode === "choice") return Boolean(selectedChoiceId);
    if (exercise.inputMode === "piano_key") return Boolean(selectedPitchClass);
    if (exercise.inputMode === "solfege_single") return enteredDegrees.length === 1;
    if (exercise.inputMode === "solfege_sequence") {
      return enteredDegrees.length === (exercise.answerDegrees?.length ?? 0);
    }
    return false;
  })();

  const handleSubmit = useCallback(() => {
    if (!exercise || !canSubmit) return;

    let isCorrect = false;
    if (exercise.inputMode === "choice") {
      isCorrect = selectedChoiceId === exercise.answerChoiceId;
    } else if (exercise.inputMode === "piano_key") {
      isCorrect =
        Tonal.Note.chroma(selectedPitchClass ?? "") ===
        Tonal.Note.chroma(exercise.answerPitchClass ?? "");
    } else if (
      exercise.inputMode === "solfege_single" ||
      exercise.inputMode === "solfege_sequence"
    ) {
      const grade = gradeDegreeSequence(
        enteredDegrees,
        exercise.answerDegrees ?? []
      );
      isCorrect = grade.allCorrect;
    }

    setSubmitted(true);
    setScore((prev) => ({
      correct: prev.correct + (isCorrect ? 1 : 0),
      total: prev.total + 1,
    }));
    setFeedback({
      correct: isCorrect,
      message: exercise.explanation,
    });
  }, [
    canSubmit,
    enteredDegrees,
    exercise,
    selectedChoiceId,
    selectedPitchClass,
  ]);

  const handleSelectDegree = useCallback(
    (deg: string) => {
      if (!exercise || submitted) return;
      if (exercise.inputMode === "solfege_single") {
        setEnteredDegrees([deg]);
      } else if (exercise.inputMode === "solfege_sequence") {
        const maxLen = exercise.answerDegrees?.length ?? 1;
        setEnteredDegrees((prev) => (prev.length < maxLen ? [...prev, deg] : prev));
      }
    },
    [exercise, submitted]
  );

  const handleUndoDegree = useCallback(() => {
    if (submitted) return;
    setEnteredDegrees((prev) => prev.slice(0, -1));
  }, [submitted]);

  const handleClearDegrees = useCallback(() => {
    if (submitted) return;
    setEnteredDegrees([]);
  }, [submitted]);

  const exercisesInCategory = EAR_TRAINING_CATALOG.filter(
    (e) => e.category === category
  );
  const pct = score.total > 0 ? Math.round((score.correct / score.total) * 100) : 0;

  return (
    <div>
      {/* Category & Exercise Selector */}
      <div className="panel">
        <div className="panel-title">Ear Studio — 4 Categories / 10 Training Modes</div>
        <div className="studio-cat-tabs">
          {(Object.keys(EAR_CATEGORY_LABELS) as EarExerciseCategory[]).map((cat) => (
            <button
              key={cat}
              type="button"
              className={`tab-btn ${category === cat ? "active" : ""}`}
              onClick={() => handleCategoryChange(cat)}
            >
              {EAR_CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>

        <div className="studio-kind-grid">
          {exercisesInCategory.map((item) => (
            <button
              key={item.kind}
              type="button"
              className={`studio-kind-card ${kind === item.kind ? "active" : ""}`}
              onClick={() => handleKindChange(item.kind)}
            >
              <div className="studio-kind-title">{item.name}</div>
              <div className="studio-kind-desc">{item.shortDesc}</div>
            </button>
          ))}
          {category === "harmony" && (
            <button
              type="button"
              className="studio-kind-card studio-link-card"
              onClick={onJumpToTrainerTexture}
            >
              <div className="studio-kind-title">10. Accompaniment Textures ↗</div>
              <div className="studio-kind-desc">
                Practice progressions with Block, Pop Groove, Arpeggio & Strum in Trainer
              </div>
            </button>
          )}
        </div>
      </div>

      {/* Settings */}
      <div className="panel">
        <div className="panel-title">Studio Settings</div>
        <div className="control-row">
          <div className="control-group">
            <label>Mode</label>
            <select value={mode} onChange={(e) => handleModeChange(e.target.value as Mode)}>
              <option value="major">Major</option>
              <option value="minor">Minor</option>
            </select>
          </div>
          <div className="control-group">
            <label>Key</label>
            <select
              value={keyId(selectedKey)}
              onChange={(e) => {
                const [tonic, m] = e.target.value.split("_");
                setSelectedKey({ tonic: tonic!, mode: m as Mode });
              }}
            >
              {keysForMode.map((k) => (
                <option key={keyId(k)} value={keyId(k)}>
                  {keyLabel(k)}
                </option>
              ))}
            </select>
          </div>
          <div className="control-group">
            <label>Difficulty</label>
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(Number(e.target.value))}
            >
              {[1, 2, 3, 4, 5].map((d) => (
                <option key={d} value={d}>
                  Level {d}
                </option>
              ))}
            </select>
          </div>
          <div className="control-group">
            <label>Speed</label>
            <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
              <option value={0.6}>0.6x (Slow)</option>
              <option value={0.8}>0.8x (Practice)</option>
              <option value={1.0}>1.0x (Normal)</option>
            </select>
          </div>
          <div className="control-group">
            <label>Timbre</label>
            <select
              value={presetId}
              onChange={(e) => onPresetIdChange(e.target.value as InstrumentPresetId)}
            >
              <option value="piano">Acoustic Piano</option>
              <option value="electric_piano">Electric Piano</option>
              <option value="pad">Warm Pad</option>
              <option value="guitar">Plucked Guitar</option>
            </select>
          </div>
          {kind === "tonic_cadence" && (
            <div className="control-group">
              <label>Sub-mode</label>
              <select
                value={submode}
                onChange={(e) =>
                  setSubmode(e.target.value as "mixed" | "find_tonic" | "cadence")
                }
              >
                <option value="mixed">Mixed</option>
                <option value="find_tonic">Find Tonic (Do)</option>
                <option value="cadence">Cadence Type</option>
              </select>
            </div>
          )}
          {(kind === "modal_ear" || kind === "scale_degree") && (
            <div className="control-group">
              <label>Tonic Drone</label>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={droneEnabled}
                  onChange={(e) => setDroneEnabled(e.target.checked)}
                />
                <span>{droneEnabled ? "On" : "Off"}</span>
              </label>
            </div>
          )}
          <button type="button" className="btn btn-primary" onClick={handleGenerate}>
            Generate Exercise
          </button>
        </div>

        <div className="score-display" style={{ marginTop: "0.75rem" }}>
          <span>
            Studio Score: <span className="score-value">{score.correct}</span>/{score.total}
          </span>
          <span>
            Rate: <span className="score-value">{pct}%</span>
          </span>
        </div>
      </div>

      {/* Active Exercise */}
      {exercise ? (
        <>
          <div className="panel">
            <div className="panel-title">{exercise.title}</div>
            <div className="exercise-prompt">{exercise.prompt}</div>

            {exercise.supportsStems && (
              <div className="stem-mixer">
                <span className="stem-label">Stem Mixer:</span>
                {(
                  [
                    ["all", "All Tracks"],
                    ["melody", "Melody Only"],
                    ["chords", "Chords Only"],
                    ["bass", "Bass Only"],
                  ] as [StemMix, string][]
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={`toggle-btn ${stemMix === id ? "active" : ""}`}
                    onClick={() => setStemMix(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            {exercise.supportsArpeggio && (
              <div className="stem-mixer">
                <span className="stem-label">Playback Style:</span>
                <button
                  type="button"
                  className={`toggle-btn ${!arpeggioMode ? "active" : ""}`}
                  onClick={() => setArpeggioMode(false)}
                >
                  Block Chord
                </button>
                <button
                  type="button"
                  className={`toggle-btn ${arpeggioMode ? "active" : ""}`}
                  onClick={() => setArpeggioMode(true)}
                >
                  Arpeggio
                </button>
              </div>
            )}

            <div className="progression-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={handlePlayExercise}
                disabled={isPlaying}
              >
                {isPlaying ? "Playing..." : "Play"}
              </button>
              {exercise.referenceNotes && exercise.referenceNotes.length > 0 && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handlePlayReference}
                  disabled={isPlaying}
                >
                  Play Reference Tonic
                </button>
              )}
              <button type="button" className="btn btn-danger" onClick={handleStop}>
                Stop
              </button>
            </div>
          </div>

          <div className="panel">
            <div className="panel-title">Your Answer</div>

            {exercise.inputMode === "choice" && exercise.choices && (
              <div className="choice-list">
                {exercise.choices.map((choice) => {
                  let cls = "choice-item";
                  if (selectedChoiceId === choice.id) cls += " selected";
                  if (submitted) {
                    if (choice.id === exercise.answerChoiceId) cls += " correct";
                    else if (selectedChoiceId === choice.id && !choice.isCorrect) cls += " incorrect";
                  }
                  return (
                    <div
                      key={choice.id}
                      className={cls}
                      onClick={() => !submitted && setSelectedChoiceId(choice.id)}
                    >
                      <div className="choice-label">
                        <strong>{choice.label}</strong>
                        {choice.sublabel && (
                          <span style={{ marginLeft: "0.6rem", color: "var(--text-dim)", fontSize: "0.82rem" }}>
                            {choice.sublabel}
                          </span>
                        )}
                      </div>
                      {submitted && choice.previewNotes && (
                        <div className="choice-actions">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              void playNotesWithOptions(choice.previewNotes!, {
                                drone: exercise.droneNotes,
                              });
                            }}
                            disabled={isPlaying}
                          >
                            {choice.previewLabel ?? "Hear"}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {(exercise.inputMode === "solfege_single" ||
              exercise.inputMode === "solfege_sequence") && (
              <div>
                {exercise.inputMode === "solfege_sequence" && (
                  <DegreeSequenceStrip
                    targetLength={exercise.answerDegrees?.length ?? 0}
                    entered={enteredDegrees}
                    answer={exercise.answerDegrees}
                    submitted={submitted}
                    onUndo={handleUndoDegree}
                    onClear={handleClearDegrees}
                  />
                )}
                <SolfegePad
                  availableDegrees={
                    exercise.availableDegrees ?? ["1", "2", "3", "4", "5", "6", "7"]
                  }
                  selectedSingle={
                    exercise.inputMode === "solfege_single"
                      ? enteredDegrees[0] ?? null
                      : null
                  }
                  disabled={submitted}
                  onSelectDegree={handleSelectDegree}
                  onBackspace={handleUndoDegree}
                  onSubmitShortcut={canSubmit ? handleSubmit : undefined}
                />
              </div>
            )}

            {exercise.inputMode === "piano_key" && (
              <MiniPianoKeyboard
                selectedPitchClass={selectedPitchClass}
                answerPitchClass={exercise.answerPitchClass}
                submitted={submitted}
                onSelectKey={(pc, midi) => {
                  if (!submitted) {
                    setSelectedPitchClass(pc);
                  }
                  void toneEngine.playChord([midi], 0.7, presetId, 0.75);
                }}
              />
            )}

            {!submitted && (
              <div className="progression-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleSubmit}
                  disabled={!canSubmit}
                >
                  Submit Answer
                </button>
              </div>
            )}
          </div>

          {feedback && (
            <div className={`feedback-panel ${feedback.correct ? "correct" : "incorrect"}`}>
              <div className={`feedback-title ${feedback.correct ? "correct" : "incorrect"}`}>
                {feedback.correct ? "Correct!" : "Incorrect"}
              </div>
              <div className="explanation">{feedback.message}</div>
              <div className="progression-actions">
                {exercise.comparisonClips?.map((clip, idx) => (
                  <button
                    key={idx}
                    type="button"
                    className="btn btn-secondary"
                    onClick={() =>
                      void playNotesWithOptions(clip.notes, { drone: clip.droneNotes })
                    }
                    disabled={isPlaying}
                  >
                    {clip.label}
                  </button>
                ))}
                <button type="button" className="btn btn-primary" onClick={handleGenerate}>
                  Next Exercise
                </button>
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="empty-state">
          <p>Select a category and mode above, then click "Generate Exercise" to begin.</p>
        </div>
      )}
    </div>
  );
}
