import React, { useState, useCallback, useMemo, useEffect, useRef } from "react";
import { MusicalKey, Mode, RomanNumeralSymbol, ChordSymbol } from "../core/harmony/types";
import { SUPPORTED_KEYS, keyLabel, keyId } from "../core/harmony/keys";
import { ProgressionTemplate } from "../core/progressions/types";
import { getAllProgressions, getProgressionsByGroup } from "../core/progressions/index";
import { Exercise, ExerciseType, ExerciseGenerationOptions } from "../core/exercises/types";
import { generateExercise } from "../core/exercises/generateExercise";
import { checkAnswer, getScore } from "../core/exercises/scoring";
import { VoicedChord } from "../core/voicing/types";
import { voiceProgression } from "../core/voicing/chooseBestVoicing";
import { getPreset } from "../core/voicing/presets";
import { buildCommonChords } from "../core/voicing/commonChords";
import { romanToChordSymbol } from "../core/harmony/roman";
import { InstrumentEvent, InstrumentPresetId } from "../core/instruments/types";
import { scheduleByTexture, TextureStyle } from "../core/playback/scheduler";
import * as toneEngine from "../core/playback/toneEngine";
import * as midiEngine from "../core/playback/midiEngine";
import { MAJOR_DIATONIC_ROMANS, MINOR_DIATONIC_ROMANS } from "../core/harmony/functionGroups";
import {
  CHOICE_COUNT_OPTIONS,
  DIFFICULTY_OPTIONS,
  TEMPO_OPTIONS,
  applyDifficultyMaxChange,
  applyDifficultyMinChange,
} from "./trainerControlOptions";
import { EarStudioPage } from "./components/EarStudioPage";

const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);

type Tab = "trainer" | "studio" | "library" | "debug";
type SoundEngine = "synth" | "midi";

export function App() {
  const [tab, setTab] = useState<Tab>("trainer");
  const [key, setKey] = useState<MusicalKey>(SUPPORTED_KEYS[0]!);
  const [mode, setMode] = useState<Mode>("major");
  const [exerciseType, setExerciseType] = useState<ExerciseType>("identify_progression");
  const [presetId, setPresetId] = useState<InstrumentPresetId>("piano");
  const [texture, setTexture] = useState<TextureStyle>("block");
  const [progressionGroup, setProgressionGroup] = useState<string>("all");
  const [difficultyMin, setDifficultyMin] = useState(1);
  const [difficultyMax, setDifficultyMax] = useState(5);
  const [tempo, setTempoState] = useState(72);
  const [choiceCount, setChoiceCount] = useState(4);
  const [showRoman, setShowRoman] = useState(false);
  const [showChoices, setShowChoices] = useState(false);
  const [allowInversions, setAllowInversions] = useState(false);
  const [soundEngine, setSoundEngine] = useState<SoundEngine>("synth");
  const [midiOutputId, setMidiOutputId] = useState<string | null>(null);
  const [midiOutputs, setMidiOutputs] = useState<{ id: string; name: string }[]>([]);
  const [midiWarning, setMidiWarning] = useState<string | null>(null);

  const [exercise, setExercise] = useState<Exercise | null>(null);
  const [selectedChoiceId, setSelectedChoiceId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ correct: boolean; explanation: string } | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const playTimerRef = useRef<number | null>(null);

  const clearPlayTimer = useCallback(() => {
    if (playTimerRef.current !== null) {
      window.clearTimeout(playTimerRef.current);
      playTimerRef.current = null;
    }
  }, []);

  const romanPool = mode === "major" ? MAJOR_DIATONIC_ROMANS : MINOR_DIATONIC_ROMANS;
  const [allowedRomans, setAllowedRomans] = useState<RomanNumeralSymbol[]>([...romanPool]);

  const handleSoundEngineChange = useCallback(async (eng: SoundEngine) => {
    setSoundEngine(eng);
    setMidiWarning(null);
    if (eng === "midi") {
      try {
        const access = await midiEngine.requestMidiAccess();
        const outputs = midiEngine.getMidiOutputs();
        const list = outputs.map((o) => ({ id: o.id!, name: o.name ?? "Unknown" }));
        setMidiOutputs(list);
        if (list.length === 0) {
          setMidiWarning("No MIDI outputs found. Create a virtual port with loopMIDI.");
        } else if (!midiOutputId) {
          midiEngine.setMidiOutput(list[0]!.id);
          setMidiOutputId(list[0]!.id);
        }
      } catch {
        setMidiWarning("MIDI access denied or not supported in this browser.");
      }
    }
  }, [midiOutputId]);

  const handleMidiOutputChange = useCallback((id: string) => {
    midiEngine.setMidiOutput(id);
    setMidiOutputId(id);
  }, []);

  useEffect(() => {
    return () => {
      clearPlayTimer();
      toneEngine.stop();
      midiEngine.stop();
    };
  }, [clearPlayTimer]);

  const currentKey = useMemo<MusicalKey>(
    () => ({ tonic: key.tonic, mode }),
    [key.tonic, mode]
  );

  const difficultyRange = useMemo<[number, number]>(
    () => [difficultyMin, difficultyMax],
    [difficultyMin, difficultyMax]
  );

  const policy = useMemo(
    () => getPreset(presetId, allowInversions),
    [presetId, allowInversions]
  );

  const voicedChords = useMemo(() => {
    if (!exercise) return [];
    const playedRomans = exercise.playedProgression ?? exercise.sourceProgression.roman;
    const actualSymbols = playedRomans.map((r) => romanToChordSymbol(r, exercise.key));
    return voiceProgression(actualSymbols, playedRomans, policy);
  }, [exercise, policy]);

  const originalEvents = useMemo(() => {
    if (!exercise) return [];
    const origRomans = exercise.sourceProgression.roman;
    const origSymbols = origRomans.map((r) => romanToChordSymbol(r, exercise.key));
    const origVoiced = voiceProgression(origSymbols, origRomans, policy);
    return scheduleByTexture(origVoiced, { tempo, beatsPerChord: 4 }, presetId, texture);
  }, [exercise, policy, tempo, presetId, texture]);

  const events = useMemo(() => {
    if (voicedChords.length === 0) return [];
    return scheduleByTexture(voicedChords, { tempo, beatsPerChord: 4 }, presetId, texture);
  }, [voicedChords, tempo, presetId, texture]);

  const choicesData = useMemo(() => {
    if (!exercise) return [];
    return exercise.choices.map((choice) => {
      const romansToPlay = choice.substitutedRoman ?? choice.roman ?? [];
      if (romansToPlay.length === 0) {
        return { chordSymbols: [], voicedChords: [], events: [] };
      }
      const chSymbols = romansToPlay.map((r) => romanToChordSymbol(r, exercise.key));
      const chVoiced = voiceProgression(chSymbols, romansToPlay, policy);
      const chEvents = scheduleByTexture(chVoiced, { tempo, beatsPerChord: 4 }, presetId, texture);
      return { chordSymbols: chSymbols, voicedChords: chVoiced, events: chEvents };
    });
  }, [exercise, policy, tempo, presetId, texture]);

  const handleGenerateExercise = useCallback(() => {
    clearPlayTimer();
    setFeedback(null);
    setSelectedChoiceId(null);
    (soundEngine === "midi" ? midiEngine : toneEngine).stop();
    setIsPlaying(false);

    const options: ExerciseGenerationOptions = {
      key: currentKey,
      allowedRomans,
      exerciseType,
      difficultyRange,
      choiceCount,
      progressionGroup: progressionGroup === "all" ? undefined : progressionGroup,
    };

    const ex = generateExercise(options);
    setExercise(ex);
  }, [clearPlayTimer, currentKey, allowedRomans, exerciseType, difficultyRange, choiceCount, progressionGroup, soundEngine]);

  const playEventList = useCallback(async (evts: InstrumentEvent[]) => {
    if (evts.length === 0) return;
    clearPlayTimer();
    if (soundEngine === "synth") {
      await toneEngine.initAudio();
      toneEngine.setTempo(tempo);
    }
    setIsPlaying(true);

    const eng = soundEngine === "midi" ? midiEngine : toneEngine;
    await eng.playEvents(evts, presetId);

    const maxTime = Math.max(...evts.map((e) => e.time + e.duration));
    playTimerRef.current = window.setTimeout(() => {
      setIsPlaying(false);
      playTimerRef.current = null;
    }, maxTime * 1000 + 200);
  }, [clearPlayTimer, presetId, tempo, soundEngine]);

  const handlePlay = useCallback(async () => {
    if (!exercise || events.length === 0) return;
    await playEventList(events);
  }, [exercise, events, playEventList]);

  const handlePlayOriginal = useCallback(async () => {
    if (!exercise || originalEvents.length === 0) return;
    await playEventList(originalEvents);
  }, [exercise, originalEvents, playEventList]);

  const handleStop = useCallback(() => {
    clearPlayTimer();
    (soundEngine === "midi" ? midiEngine : toneEngine).stop();
    setIsPlaying(false);
  }, [clearPlayTimer, soundEngine]);

  const handlePlayChord = useCallback(
    async (index: number) => {
      const vc = voicedChords[index];
      if (!vc) return;
      clearPlayTimer();
      const eng = soundEngine === "midi" ? midiEngine : toneEngine;
      eng.stop();
      setIsPlaying(false);
      const secondsPerBeat = 60 / tempo;
      const secondsPerChord = secondsPerBeat * 4;
      await eng.playChord(vc.allNotes, secondsPerChord * 0.98, presetId);
    },
    [clearPlayTimer, voicedChords, tempo, presetId, soundEngine]
  );

  const handlePlayChoice = useCallback(async (choiceIndex: number) => {
    const data = choicesData[choiceIndex];
    if (!data || data.events.length === 0) return;
    await playEventList(data.events);
  }, [choicesData, playEventList]);

  const handlePlayChoiceChord = useCallback(async (choiceIndex: number, chordIndex: number) => {
    const data = choicesData[choiceIndex];
    if (!data) return;
    const vc = data.voicedChords[chordIndex];
    if (!vc) return;
    clearPlayTimer();
    const eng = soundEngine === "midi" ? midiEngine : toneEngine;
    eng.stop();
    setIsPlaying(false);
    const secondsPerBeat = 60 / tempo;
    const secondsPerChord = secondsPerBeat * 4;
    await eng.playChord(vc.allNotes, secondsPerChord * 0.98, presetId);
  }, [clearPlayTimer, choicesData, tempo, presetId, soundEngine]);

  const handlePlayNotes = useCallback(async (notes: number[]) => {
    if (notes.length === 0) return;
    clearPlayTimer();
    const eng = soundEngine === "midi" ? midiEngine : toneEngine;
    eng.stop();
    setIsPlaying(false);
    const secondsPerBeat = 60 / tempo;
    const secondsPerChord = secondsPerBeat * 4;
    await eng.playChord(notes, secondsPerChord * 0.98, presetId);
  }, [clearPlayTimer, tempo, presetId, soundEngine]);

  const handleSelectChoice = useCallback((choiceId: string) => {
    if (feedback) return;
    setSelectedChoiceId(choiceId);
  }, [feedback]);

  const handleSubmitAnswer = useCallback(() => {
    if (!exercise || !selectedChoiceId) return;
    const result = checkAnswer(exercise.id, selectedChoiceId, exercise.answerChoiceId);

    const selectedChoice = exercise.choices.find((c) => c.id === selectedChoiceId);
    setFeedback({
      correct: result.isCorrect,
      explanation: exercise.explanation + (selectedChoice && !result.isCorrect
        ? ` 你选择了：${selectedChoice.label}`
        : ""),
    });
    setShowChoices(true);
  }, [exercise, selectedChoiceId]);

  const handleModeChange = useCallback((newMode: Mode) => {
    setMode(newMode);
    setAllowedRomans(newMode === "major" ? [...MAJOR_DIATONIC_ROMANS] : [...MINOR_DIATONIC_ROMANS]);
    const firstKeyForMode = SUPPORTED_KEYS.find((k) => k.mode === newMode) ?? SUPPORTED_KEYS[0]!;
    setKey(firstKeyForMode);
  }, []);

  const score = getScore();

  const progressionsFilter = progressionGroup !== "all";

  const libraryProgressions = useMemo(() => {
    if (progressionsFilter) {
      return getProgressionsByGroup(progressionGroup);
    }
    return getAllProgressions();
  }, [progressionGroup, progressionsFilter]);

  return (
    <>
      <header className="app-header">
        <h1>和弦与练耳训练器</h1>
        <nav className="tab-nav">
          <button className={`tab-btn ${tab === "trainer" ? "active" : ""}`} onClick={() => setTab("trainer")}>
            和弦进行
          </button>
          <button className={`tab-btn ${tab === "studio" ? "active" : ""}`} onClick={() => setTab("studio")}>
            视唱练耳
          </button>
          <button className={`tab-btn ${tab === "library" ? "active" : ""}`} onClick={() => setTab("library")}>
            进行曲库
          </button>
          <button className={`tab-btn ${tab === "debug" ? "active" : ""}`} onClick={() => setTab("debug")}>
            调试视图
          </button>
        </nav>
      </header>

      <main className="app-main">
        {tab === "trainer" && (
          <TrainerPage
            selectedKey={currentKey}
            mode={mode}
            exerciseType={exerciseType}
            presetId={presetId}
            texture={texture}
            progressionGroup={progressionGroup}
            difficultyMin={difficultyMin}
            difficultyMax={difficultyMax}
            tempo={tempo}
            choiceCount={choiceCount}
            showRoman={showRoman}
            showChoices={showChoices}
            allowInversions={allowInversions}
            allowedRomans={allowedRomans}
            exercise={exercise}
            voicedChords={voicedChords}
            choicesData={choicesData}
            selectedChoiceId={selectedChoiceId}
            feedback={feedback}
            isPlaying={isPlaying}
            score={score}
            onModeChange={handleModeChange}
            onKeyChange={setKey}
            onExerciseTypeChange={setExerciseType}
            onPresetIdChange={setPresetId}
            onTextureChange={setTexture}
            onProgressionGroupChange={setProgressionGroup}
            onDifficultyMinChange={(v) => {
              const next = applyDifficultyMinChange(v, difficultyMax);
              setDifficultyMin(next.min);
              setDifficultyMax(next.max);
            }}
            onDifficultyMaxChange={(v) => {
              const next = applyDifficultyMaxChange(difficultyMin, v);
              setDifficultyMin(next.min);
              setDifficultyMax(next.max);
            }}
            onTempoChange={setTempoState}
            onChoiceCountChange={setChoiceCount}
            onShowRomanChange={setShowRoman}
            onShowChoicesChange={setShowChoices}
            onAllowInversionsChange={setAllowInversions}
            onGenerateExercise={handleGenerateExercise}
            onPlay={handlePlay}
            onPlayOriginal={handlePlayOriginal}
            onStop={handleStop}
            onSelectChoice={handleSelectChoice}
            onSubmitAnswer={handleSubmitAnswer}
            onPlayChord={handlePlayChord}
            onPlayChoice={handlePlayChoice}
            onPlayChoiceChord={handlePlayChoiceChord}
            onPlayNotes={handlePlayNotes}
            soundEngine={soundEngine}
            midiOutputId={midiOutputId}
            midiOutputs={midiOutputs}
            midiWarning={midiWarning}
            onSoundEngineChange={handleSoundEngineChange}
            onMidiOutputChange={handleMidiOutputChange}
          />
        )}

        {tab === "studio" && (
          <EarStudioPage
            presetId={presetId}
            onPresetIdChange={setPresetId}
            onJumpToTrainerTexture={() => {
              setTexture("pop_groove");
              setTab("trainer");
            }}
          />
        )}

        {tab === "library" && (
          <LibraryPage progressions={libraryProgressions} />
        )}

        {tab === "debug" && (
          <DebugPage
            exercise={exercise}
            voicedChords={voicedChords}
            events={events}
          />
        )}
      </main>
    </>
  );
}

interface TrainerPageProps {
  selectedKey: MusicalKey;
  mode: Mode;
  exerciseType: ExerciseType;
  presetId: InstrumentPresetId;
  texture: TextureStyle;
  progressionGroup: string;
  difficultyMin: number;
  difficultyMax: number;
  tempo: number;
  choiceCount: number;
  showRoman: boolean;
  showChoices: boolean;
  allowInversions: boolean;
  allowedRomans: RomanNumeralSymbol[];
  exercise: Exercise | null;
  voicedChords: VoicedChord[];
  choicesData: { chordSymbols: ChordSymbol[]; voicedChords: VoicedChord[]; events: InstrumentEvent[] }[];
  selectedChoiceId: string | null;
  feedback: { correct: boolean; explanation: string } | null;
  isPlaying: boolean;
  score: { correct: number; total: number; percentage: number };
  onModeChange: (mode: Mode) => void;
  onKeyChange: (key: MusicalKey) => void;
  onExerciseTypeChange: (type: ExerciseType) => void;
  onPresetIdChange: (presetId: InstrumentPresetId) => void;
  onTextureChange: (texture: TextureStyle) => void;
  onProgressionGroupChange: (group: string) => void;
  onDifficultyMinChange: (v: number) => void;
  onDifficultyMaxChange: (v: number) => void;
  onTempoChange: (v: number) => void;
  onChoiceCountChange: (v: number) => void;
  onShowRomanChange: (v: boolean) => void;
  onShowChoicesChange: (v: boolean) => void;
  onAllowInversionsChange: (v: boolean) => void;
  onGenerateExercise: () => void;
  onPlay: () => void;
  onPlayOriginal: () => void;
  onStop: () => void;
  onSelectChoice: (id: string) => void;
  onSubmitAnswer: () => void;
  onPlayChord: (index: number) => void;
  onPlayChoice: (choiceIndex: number) => void;
  onPlayChoiceChord: (choiceIndex: number, chordIndex: number) => void;
  onPlayNotes: (notes: number[]) => void;
  soundEngine: SoundEngine;
  midiOutputId: string | null;
  midiOutputs: { id: string; name: string }[];
  midiWarning: string | null;
  onSoundEngineChange: (eng: SoundEngine) => void;
  onMidiOutputChange: (id: string) => void;
}

function TrainerPage(props: TrainerPageProps) {
  const keysForMode = SUPPORTED_KEYS.filter((k) => k.mode === props.mode);
  const [showCommonChords, setShowCommonChords] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(
    isMobile && sessionStorage.getItem("muteBannerDismissed") === "1"
  );

  const commonChordsData = useMemo(() => {
    const policy = getPreset(props.presetId, props.allowInversions);
    return buildCommonChords(props.selectedKey, policy);
  }, [props.selectedKey, props.presetId, props.allowInversions]);

  const dismissBanner = () => {
    setBannerDismissed(true);
    sessionStorage.setItem("muteBannerDismissed", "1");
  };

  return (
    <div>
      {isMobile && !bannerDismissed && (
        <div className="mute-banner">
          <div className="mute-banner-body">
            <span className="mute-banner-icon">&#x1F507;</span>
            <span>
              如果听不到声音，请确认设备侧面的<strong>静音开关</strong>已关闭。
            </span>
          </div>
          <button className="mute-banner-close" onClick={dismissBanner} aria-label="关闭提示">
            &times;
          </button>
        </div>
      )}
      <div className="panel">
        <div className="panel-header-row">
          <div className="panel-title">训练设置</div>
          <div className="score-display">
            <span>
              得分：<span className="score-value">{props.score.correct}</span>/{props.score.total}
            </span>
            <span>
              正确率：<span className="score-value">{props.score.percentage}%</span>
            </span>
          </div>
        </div>
        <div className="control-row">
          <div className="control-group">
            <label>调式</label>
            <select value={props.mode} onChange={(e) => props.onModeChange(e.target.value as Mode)}>
              <option value="major">大调</option>
              <option value="minor">小调</option>
            </select>
          </div>
          <div className="control-group">
            <label>主音调性</label>
            <select
              value={keyId(props.selectedKey)}
              onChange={(e) => {
                const parts = e.target.value.split("_");
                props.onKeyChange({ tonic: parts[0]!, mode: parts[1] as Mode });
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
            <label>练习题型</label>
            <select value={props.exerciseType} onChange={(e) => props.onExerciseTypeChange(e.target.value as ExerciseType)}>
              <option value="identify_progression">听辨和弦进行</option>
              <option value="fill_missing_chord">和弦填空</option>
              <option value="detect_replacement">和弦替换检测</option>
            </select>
          </div>
          <div className="control-group">
            <label>乐器音色</label>
            <select
              value={props.presetId}
              onChange={(e) => props.onPresetIdChange(e.target.value as InstrumentPresetId)}
            >
              <option value="piano">钢琴</option>
              <option value="strings">弦乐</option>
              <option value="guitar">电吉他 (Clean)</option>
              <option value="pad">合成器 Pad</option>
              <option value="electric_piano">电钢</option>
            </select>
          </div>
          <div className="control-group">
            <label>伴奏织体</label>
            <select
              value={props.texture}
              onChange={(e) => props.onTextureChange(e.target.value as TextureStyle)}
            >
              <option value="block">柱式和弦</option>
              <option value="pop_groove">流行切分</option>
              <option value="arpeggio_up">上行琶音</option>
              <option value="arpeggio_down">下行琶音</option>
              <option value="strum_down">吉他扫弦</option>
            </select>
          </div>
          <div className="control-group">
            <label>音源引擎</label>
            <select
              value={props.soundEngine}
              onChange={(e) => props.onSoundEngineChange(e.target.value as SoundEngine)}
            >
              <option value="synth">Web Audio 合成器</option>
              <option value="midi">MIDI 输出</option>
            </select>
          </div>
          <div className="control-group">
            <label>允许转位</label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={props.allowInversions}
                onChange={(e) => props.onAllowInversionsChange(e.target.checked)}
              />
              <span>开启</span>
            </label>
          </div>
          {props.soundEngine === "midi" && props.midiWarning && (
            <div className="control-group" style={{ flexBasis: "100%" }}>
              <span style={{ color: "var(--warning)", fontSize: "0.8rem" }}>{props.midiWarning}</span>
            </div>
          )}
          {props.soundEngine === "midi" && props.midiOutputs.length > 0 && (
            <div className="control-group">
              <label>MIDI 端口</label>
              <select
                value={props.midiOutputId ?? ""}
                onChange={(e) => props.onMidiOutputChange(e.target.value)}
              >
                {props.midiOutputs.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="control-group">
            <label>进行分组</label>
            <select value={props.progressionGroup} onChange={(e) => props.onProgressionGroupChange(e.target.value)}>
              <option value="all">全部</option>
              <option value="majorBasic">大调基础</option>
              <option value="minorBasic">小调基础</option>
              <option value="pop">流行进行</option>
              <option value="jazzBasic">爵士基础</option>
            </select>
          </div>
        </div>

        <div className="control-row" style={{ marginTop: "0.85rem" }}>
          <div className="control-group">
            <label>最低难度</label>
            <select
              value={props.difficultyMin}
              onChange={(e) => props.onDifficultyMinChange(Number(e.target.value))}
            >
              {DIFFICULTY_OPTIONS.map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </div>
          <div className="control-group">
            <label>最高难度</label>
            <select
              value={props.difficultyMax}
              onChange={(e) => props.onDifficultyMaxChange(Number(e.target.value))}
            >
              {DIFFICULTY_OPTIONS.map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </div>
          <div className="control-group">
            <label>速度 (BPM)</label>
            <select
              value={props.tempo}
              onChange={(e) => props.onTempoChange(Number(e.target.value))}
            >
              {TEMPO_OPTIONS.map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </div>
          <div className="control-group">
            <label>选项数量</label>
            <select
              value={props.choiceCount}
              onChange={(e) => props.onChoiceCountChange(Number(e.target.value))}
            >
              {CHOICE_COUNT_OPTIONS.map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </div>
          <button className="btn btn-primary" onClick={props.onGenerateExercise}>
            生成练习
          </button>
        </div>
      </div>

      <div className="panel">
        <div className="panel-header-row">
          <div className="panel-title">常用顺阶和弦</div>
          <button
            className={`toggle-btn ${showCommonChords ? "active" : ""}`}
            onClick={() => setShowCommonChords(!showCommonChords)}
          >
            {showCommonChords ? "收起" : "展开"}
          </button>
        </div>
        {showCommonChords && (
          <div className="common-chords-container">
            <div className="common-chords-row">
              {commonChordsData.map((entry) => (
                <div key={entry.degree} className="common-chord-col">
                  <span className="common-chord-degree">{entry.degree}</span>
                  <span
                    className="progression-chord clickable"
                    onClick={() => props.onPlayNotes(entry.triadNotes)}
                  >
                    {entry.triad}
                  </span>
                  <span
                    className="progression-chord clickable"
                    onClick={() => props.onPlayNotes(entry.seventhNotes)}
                  >
                    {entry.seventh}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {props.exercise && (
        <>
          <div className="panel">
            <div className="panel-title">练习题目</div>
            <div className="exercise-prompt">{props.exercise.prompt}</div>

            {props.exercise.type === "identify_progression" && (
              <div className="toggle-row">
                <button
                  className={`toggle-btn ${props.showRoman ? "active" : ""}`}
                  onClick={() => props.onShowRomanChange(!props.showRoman)}
                >
                  {props.showRoman ? "隐藏进行" : "显示进行"}
                </button>
              </div>
            )}

            <div
              className={`progression-display ${
                props.exercise.type !== "identify_progression" || props.showRoman
                  ? "visible"
                  : "hidden-progression"
              }`}
            >
              {(props.exercise.promptProgression ?? props.exercise.sourceProgression.roman).map((r, i) => (
                <span
                  key={i}
                  className={`progression-chord ${r === null ? "gap" : "clickable"}`}
                  onClick={() => {
                    if (r !== null && props.voicedChords[i]) {
                      props.onPlayChord(i);
                    }
                  }}
                >
                  {r === null ? "?" : i < props.exercise!.renderedChords.length ? props.exercise!.renderedChords[i] : r}
                </span>
              ))}
            </div>

            <div className="progression-actions">
              <button className="btn btn-primary" onClick={props.onPlay} disabled={props.isPlaying}>
                {props.isPlaying ? "播放中..." : "播放"}
              </button>
              <button className="btn btn-danger" onClick={props.onStop}>
                停止
              </button>
            </div>
          </div>

          <div className="panel">
            <div className="panel-title">作答区</div>

            {!props.feedback && (
              <div className="toggle-row">
                <button
                  className={`toggle-btn ${props.showChoices ? "active" : ""}`}
                  onClick={() => props.onShowChoicesChange(!props.showChoices)}
                >
                  {props.showChoices ? "隐藏选项" : "显示选项"}
                </button>
              </div>
            )}

            <div className={`choice-list ${!props.feedback && !props.showChoices ? "hidden-progression" : ""}`}>
              {props.exercise.choices.map((choice, ci) => {
                let cls = "choice-item";
                if (props.selectedChoiceId === choice.id) cls += " selected";
                if (props.feedback) {
                  if (choice.id === props.exercise!.answerChoiceId) cls += " correct";
                  else if (props.selectedChoiceId === choice.id && !choice.isCorrect) cls += " incorrect";
                }
                return (
                  <div
                    key={choice.id}
                    className={cls}
                    onClick={() => !props.feedback && props.onSelectChoice(choice.id)}
                  >
                    <div className="choice-label">
                      {choice.label}
                      {choice.functions && choice.functions.length > 0 && (
                        <span style={{ marginLeft: "0.5rem", color: "var(--text-dim)", fontSize: "0.8rem" }}>
                          [{choice.functions.join(" → ")}]
                        </span>
                      )}
                    </div>
                    {props.feedback && props.choicesData[ci] && props.choicesData[ci].chordSymbols.length > 0 && (
                      <div className="choice-details">
                        <div className="choice-chords">
                          {props.choicesData[ci].chordSymbols.map((sym, si) => (
                            <span
                              key={si}
                              className="progression-chord clickable"
                              onClick={(e) => {
                                e.stopPropagation();
                                props.onPlayChoiceChord(ci, si);
                              }}
                            >
                              {sym}
                            </span>
                          ))}
                        </div>
                        <div className="choice-actions">
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              props.onPlayChoice(ci);
                            }}
                            disabled={props.isPlaying}
                          >
                            {props.isPlaying ? "播放中..." : "试听"}
                          </button>
                          <button
                            className="btn btn-danger btn-sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              props.onStop();
                            }}
                          >
                            停止
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {props.selectedChoiceId && !props.feedback && (
              <div className="progression-actions">
                <button className="btn btn-primary" onClick={props.onSubmitAnswer}>
                  提交答案
                </button>
              </div>
            )}
          </div>

          {props.feedback && (
            <div className={`feedback-panel ${props.feedback.correct ? "correct" : "incorrect"}`}>
              <div className={`feedback-title ${props.feedback.correct ? "correct" : "incorrect"}`}>
                {props.feedback.correct ? "回答正确！" : "回答错误"}
              </div>
              <div className="explanation">{props.feedback.explanation}</div>
              <div className="progression-actions">
                {props.exercise.type === "detect_replacement" && (
                  <>
                    <button
                      className="btn btn-secondary"
                      onClick={props.onPlayOriginal}
                      disabled={props.isPlaying}
                    >
                      播放原进行
                    </button>
                    <button
                      className="btn btn-secondary"
                      onClick={props.onPlay}
                      disabled={props.isPlaying}
                    >
                      播放替换版
                    </button>
                  </>
                )}
                <button className="btn btn-primary" onClick={props.onGenerateExercise}>
                  下一题
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {!props.exercise && (
        <div className="empty-state">
          <p>请先在上方设置参数，然后点击「生成练习」开始训练。</p>
        </div>
      )}
    </div>
  );
}

interface LibraryPageProps {
  progressions: ProgressionTemplate[];
}

function LibraryPage({ progressions }: LibraryPageProps) {
  const [filterMode, setFilterMode] = useState<string>("all");
  const [filterGroup, setFilterGroup] = useState<string>("all");

  const filtered = progressions.filter((p) => {
    if (filterMode !== "all" && p.mode !== filterMode) return false;
    if (filterGroup !== "all" && !p.tags.includes(filterGroup)) return false;
    return true;
  });

  return (
    <div>
      <div className="panel">
        <div className="panel-title">和弦进行曲库（共 {filtered.length} 条）</div>
        <div className="control-row">
          <div className="control-group">
            <label>调式</label>
            <select value={filterMode} onChange={(e) => setFilterMode(e.target.value)}>
              <option value="all">全部</option>
              <option value="major">大调</option>
              <option value="minor">小调</option>
            </select>
          </div>
          <div className="control-group">
            <label>风格标签</label>
            <select value={filterGroup} onChange={(e) => setFilterGroup(e.target.value)}>
              <option value="all">全部</option>
              <option value="basic">基础</option>
              <option value="cadence">终止式</option>
              <option value="pop">流行</option>
              <option value="jazz">爵士</option>
              <option value="rock">摇滚</option>
              <option value="extended">扩展进行</option>
            </select>
          </div>
        </div>
      </div>

      <div className="panel">
        <div className="library-list">
          {filtered.map((p) => (
            <div key={p.id} className="library-item">
              <span className="library-roman">{p.roman.join(" → ")}</span>
              <span className="library-desc">{p.title} — {p.description || ""}</span>
              <span className="library-diff">L{p.difficulty}</span>
              {p.tags.slice(0, 3).map((t) => (
                <span key={t} className="library-tag">{t}</span>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

interface DebugPageProps {
  exercise: Exercise | null;
  voicedChords: VoicedChord[];
  events: InstrumentEvent[];
}

function DebugPage({ exercise, voicedChords, events }: DebugPageProps) {
  return (
    <div>
      <div className="panel">
        <div className="panel-title">调试视图</div>
        <p style={{ fontSize: "0.85rem", color: "var(--text-dim)" }}>
          此处展示当前题目的内部状态、Voicing MIDI 音高与调度事件，供开发与测试检查。
        </p>
      </div>

      <div className="debug-section">
        <h3>当前题目 (Exercise)</h3>
        <div className="debug-json">{JSON.stringify(exercise, null, 2) || "尚未生成题目"}</div>
      </div>

      <div className="debug-section">
        <h3>和声排列 (Voiced Chords)</h3>
        <div className="debug-json">{JSON.stringify(voicedChords, null, 2) || "尚未计算排列"}</div>
      </div>

      <div className="debug-section">
        <h3>音频事件 (Instrument Events)</h3>
        <div className="debug-json">{JSON.stringify(events, null, 2) || "尚未调度事件"}</div>
      </div>
    </div>
  );
}
