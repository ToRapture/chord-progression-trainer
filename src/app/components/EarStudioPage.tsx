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
  IntervalPresentationMode,
  buildScaleReferenceNotes,
  buildTonicReferenceNotes,
  degreeToMidi,
  generateEarExercise,
  gradeDegreeSequence,
  prependTonicChordAnchor,
  updateIntervalExercisePresentation,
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
  const [intervalMode, setIntervalMode] = useState<IntervalPresentationMode>("mixed");

  const [droneEnabled, setDroneEnabled] = useState<boolean>(false);
  const [stemMix, setStemMix] = useState<StemMix>("all");
  const [arpeggioMode, setArpeggioMode] = useState<boolean>(false);
  const [chordContextAnchor, setChordContextAnchor] = useState<boolean>(true);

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

  const handleIntervalModeChange = useCallback(
    (newMode: IntervalPresentationMode) => {
      setIntervalMode(newMode);
      if (exercise && exercise.kind === "interval") {
        clearTimer();
        toneEngine.stop();
        setIsPlaying(false);
        const updated = updateIntervalExercisePresentation(exercise, newMode);
        setExercise(updated);
        if (feedback) {
          setFeedback({ ...feedback, message: updated.explanation });
        }
      }
    },
    [clearTimer, exercise, feedback]
  );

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
      }, maxEnd * 1000 + 240);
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
      intervalMode,
    });
    setExercise(ex);
  }, [clearTimer, difficulty, intervalMode, kind, mode, selectedKey.tonic, submode]);

  const handlePlayExercise = useCallback(async () => {
    if (!exercise) return;
    const baseNotes =
      exercise.supportsArpeggio && arpeggioMode && exercise.arpeggioNotes
        ? exercise.arpeggioNotes
        : exercise.supportsArpeggio && !arpeggioMode && exercise.blockNotes
        ? exercise.blockNotes
        : exercise.notes;

    const notesToPlay =
      exercise.kind === "chord_quality" && chordContextAnchor
        ? prependTonicChordAnchor(exercise.key, baseNotes)
        : baseNotes;

    await playNotesWithOptions(notesToPlay, {
      drone: exercise.droneNotes,
      mutedTracks: getMutedTracks(),
    });
  }, [arpeggioMode, chordContextAnchor, exercise, getMutedTracks, playNotesWithOptions]);

  const handlePlayReference = useCallback(async () => {
    if (!exercise?.referenceNotes) return;
    await playNotesWithOptions(exercise.referenceNotes);
  }, [exercise, playNotesWithOptions]);

  const handlePlayScale = useCallback(async () => {
    if (!exercise) return;
    await playNotesWithOptions(buildScaleReferenceNotes(exercise.key));
  }, [exercise, playNotesWithOptions]);

  const handlePlayTonic = useCallback(async () => {
    if (!exercise) return;
    const octave = exercise.kind === "bass_line" ? 3 : 4;
    await playNotesWithOptions(buildTonicReferenceNotes(exercise.key, octave));
  }, [exercise, playNotesWithOptions]);

  const handleAuditionDegree = useCallback(
    (deg: string) => {
      if (!exercise || !submitted) return;
      const octave = exercise.kind === "bass_line" ? 3 : 4;
      const midi = degreeToMidi(deg, exercise.key, octave);
      void toneEngine.playChord([midi], 0.9, presetId, 0.78);
    },
    [exercise, presetId, submitted]
  );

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
      {/* 类别与训练模式选择 */}
      <div className="panel">
        <div className="panel-header-row">
          <div className="panel-title">视唱练耳工坊（4 大类 / 11 项训练）</div>
          <div className="score-display">
            <span>
              工坊得分：<span className="score-value">{score.correct}</span>/{score.total}
            </span>
            <span>
              正确率：<span className="score-value">{pct}%</span>
            </span>
          </div>
        </div>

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
              <div className="studio-kind-title">11. 伴奏织体扒和声 ↗</div>
              <div className="studio-kind-desc">
                前往「和弦进行」页，使用柱式、流行切分、琶音、扫弦进行实战听辨
              </div>
            </button>
          )}
        </div>
      </div>

      {/* 工坊设置 */}
      <div className="panel">
        <div className="panel-title">工坊设置</div>
        <div className="control-row">
          <div className="control-group">
            <label>调式</label>
            <select value={mode} onChange={(e) => handleModeChange(e.target.value as Mode)}>
              <option value="major">大调</option>
              <option value="minor">小调</option>
            </select>
          </div>
          <div className="control-group">
            <label>主音调性</label>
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
            <label>难度等级</label>
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(Number(e.target.value))}
            >
              {[1, 2, 3, 4, 5].map((d) => (
                <option key={d} value={d}>
                  难度 {d}
                </option>
              ))}
            </select>
          </div>
          <div className="control-group">
            <label>播放倍速</label>
            <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
              <option value={0.6}>0.6x（超慢）</option>
              <option value={0.8}>0.8x（偏慢）</option>
              <option value={1.0}>1.0x（标准）</option>
              <option value={1.25}>1.25x（较快）</option>
            </select>
          </div>
          <div className="control-group">
            <label>乐器音色</label>
            <select
              value={presetId}
              onChange={(e) => onPresetIdChange(e.target.value as InstrumentPresetId)}
            >
              <option value="piano">钢琴</option>
              <option value="strings">弦乐</option>
              <option value="guitar">电吉他 (Clean)</option>
              <option value="pad">合成器 Pad</option>
              <option value="electric_piano">电钢</option>
            </select>
          </div>
          {kind === "interval" && (
            <div className="control-group">
              <label>音程形式</label>
              <select
                value={intervalMode}
                onChange={(e) =>
                  handleIntervalModeChange(e.target.value as IntervalPresentationMode)
                }
              >
                <option value="mixed">混合随机（和声 + 旋律）</option>
                <option value="harmonic">和声音程（同时发声）</option>
                <option value="melodic">旋律音程（上下行随机）</option>
                <option value="melodic_asc">旋律音程（上行）</option>
                <option value="melodic_desc">旋律音程（下行）</option>
              </select>
            </div>
          )}
          {kind === "tonic_cadence" && (
            <div className="control-group">
              <label>子模式</label>
              <select
                value={submode}
                onChange={(e) =>
                  setSubmode(e.target.value as "mixed" | "find_tonic" | "cadence")
                }
              >
                <option value="mixed">混合随机</option>
                <option value="find_tonic">寻找主音 (Do)</option>
                <option value="cadence">终止式听辨</option>
              </select>
            </div>
          )}
          {(kind === "modal_ear" ||
            kind === "scale_degree" ||
            kind === "interval" ||
            kind === "chord_quality") && (
            <div className="control-group">
              <label>主音持续音 (Drone)</label>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={droneEnabled}
                  onChange={(e) => setDroneEnabled(e.target.checked)}
                />
                <span>{droneEnabled ? "开启" : "关闭"}</span>
              </label>
            </div>
          )}
          <button type="button" className="btn btn-primary" onClick={handleGenerate}>
            生成练习
          </button>
        </div>
      </div>

      {/* 当前题目 */}
      {exercise ? (
        <>
          <div className="panel">
            <div className="panel-title">{exercise.title}</div>
            <div className="exercise-prompt">{exercise.prompt}</div>

            {exercise.referenceLabel && (
              <div className="reference-info">
                <span className="reference-info-label">定调参考：</span>
                <span className="reference-info-value">{exercise.referenceLabel}</span>
              </div>
            )}

            {exercise.supportsStems && (
              <div className="stem-mixer">
                <span className="stem-label">分轨混音：</span>
                {(
                  [
                    ["all", "全轨合奏"],
                    ["melody", "仅旋律"],
                    ["chords", "仅和弦"],
                    ["bass", "仅低音"],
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
                <span className="stem-label">演奏方式：</span>
                <button
                  type="button"
                  className={`toggle-btn ${!arpeggioMode ? "active" : ""}`}
                  onClick={() => setArpeggioMode(false)}
                >
                  柱式和弦
                </button>
                <button
                  type="button"
                  className={`toggle-btn ${arpeggioMode ? "active" : ""}`}
                  onClick={() => setArpeggioMode(true)}
                >
                  分解琶音
                </button>
              </div>
            )}

            {exercise.kind === "chord_quality" && (
              <div className="stem-mixer">
                <span className="stem-label">调性语境：</span>
                <button
                  type="button"
                  className={`toggle-btn ${chordContextAnchor ? "active" : ""}`}
                  onClick={() => setChordContextAnchor(true)}
                >
                  先播主和弦定调
                </button>
                <button
                  type="button"
                  className={`toggle-btn ${!chordContextAnchor ? "active" : ""}`}
                  onClick={() => setChordContextAnchor(false)}
                >
                  仅目标和弦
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
                {isPlaying ? "播放中..." : "播放题目"}
              </button>
              {exercise.referenceNotes && exercise.referenceNotes.length > 0 && (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={handlePlayReference}
                    disabled={isPlaying}
                  >
                    播放定调参考
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={handlePlayScale}
                    disabled={isPlaying}
                  >
                    播放音阶
                  </button>
                </>
              )}
              {exercise.inputMode !== "piano_key" && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handlePlayTonic}
                  disabled={isPlaying}
                >
                  播放主音
                </button>
              )}
              <button type="button" className="btn btn-danger" onClick={handleStop}>
                停止
              </button>
            </div>
          </div>

          <div className="panel">
            <div className="panel-title">作答区</div>

            {exercise.inputMode === "choice" && exercise.choices && (
              <div className={`choice-list${exercise.kind === "interval" ? " choice-grid" : ""}`}>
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
                          <span className="choice-sublabel">
                            {choice.sublabel}
                          </span>
                        )}
                      </div>
                      {submitted &&
                        (choice.previewNotes ||
                          choice.previewBlockNotes ||
                          choice.previewArpeggioNotes) && (
                        <div className="choice-actions">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              const previewNotes =
                                exercise.supportsArpeggio &&
                                arpeggioMode &&
                                choice.previewArpeggioNotes
                                  ? choice.previewArpeggioNotes
                                  : exercise.supportsArpeggio &&
                                    !arpeggioMode &&
                                    choice.previewBlockNotes
                                  ? choice.previewBlockNotes
                                  : choice.previewNotes;
                              if (!previewNotes) return;
                              void playNotesWithOptions(previewNotes, {
                                drone: exercise.droneNotes,
                              });
                            }}
                            disabled={isPlaying}
                          >
                            {choice.previewLabel ?? "试听"}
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
                  onAuditionDegree={submitted ? handleAuditionDegree : undefined}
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
                  void toneEngine.playChord([midi], 0.85, presetId, 0.75);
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
                  提交答案
                </button>
              </div>
            )}
          </div>

          {feedback && (
            <div className={`feedback-panel ${feedback.correct ? "correct" : "incorrect"}`}>
              <div className={`feedback-title ${feedback.correct ? "correct" : "incorrect"}`}>
                {feedback.correct ? "回答正确！" : "回答错误"}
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
                  下一题
                </button>
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="empty-state">
          <p>请在上方选择训练类别和模式，然后点击「生成练习」开始训练。</p>
        </div>
      )}
    </div>
  );
}
