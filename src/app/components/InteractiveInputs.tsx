import React, { useEffect } from "react";
import * as Tonal from "tonal";

const DIATONIC_SOLFEGE: { deg: string; solfege: string }[] = [
  { deg: "1", solfege: "Do" },
  { deg: "2", solfege: "Re" },
  { deg: "3", solfege: "Mi" },
  { deg: "4", solfege: "Fa" },
  { deg: "5", solfege: "Sol" },
  { deg: "6", solfege: "La" },
  { deg: "7", solfege: "Ti" },
];

const CHROMATIC_LABELS: Record<string, string> = {
  b3: "Me",
  "#3": "Mi",
  "#4": "Fi",
  b6: "Le",
  "#6": "La",
  b7: "Te",
  "#7": "Ti",
};

interface SolfegePadProps {
  availableDegrees: string[];
  selectedSingle?: string | null;
  disabled?: boolean;
  onSelectDegree: (deg: string) => void;
  onAuditionDegree?: (deg: string) => void;
  onBackspace?: () => void;
  onSubmitShortcut?: () => void;
}

export function SolfegePad({
  availableDegrees,
  selectedSingle,
  disabled,
  onSelectDegree,
  onAuditionDegree,
  onBackspace,
  onSubmitShortcut,
}: SolfegePadProps) {
  const isAuditionMode = Boolean(disabled && onAuditionDegree);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;

      if (disabled) {
        if (onAuditionDegree && e.key >= "1" && e.key <= "7") {
          if (availableDegrees.includes(e.key)) {
            e.preventDefault();
            onAuditionDegree(e.key);
          }
        }
        return;
      }

      if (e.key >= "1" && e.key <= "7") {
        if (availableDegrees.includes(e.key)) {
          e.preventDefault();
          onSelectDegree(e.key);
        }
      } else if (e.key === "Backspace" && onBackspace) {
        e.preventDefault();
        onBackspace();
      } else if (e.key === "Enter" && onSubmitShortcut) {
        e.preventDefault();
        onSubmitShortcut();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [availableDegrees, disabled, onAuditionDegree, onSelectDegree, onBackspace, onSubmitShortcut]);

  const chromaticDegrees = availableDegrees.filter(
    (d) => !DIATONIC_SOLFEGE.some((s) => s.deg === d)
  );

  return (
    <div className="solfege-pad">
      <div className="solfege-row">
        {DIATONIC_SOLFEGE.map(({ deg, solfege }) => {
          const active = selectedSingle === deg;
          const isAvailable = availableDegrees.includes(deg);
          return (
            <button
              key={deg}
              type="button"
              disabled={isAuditionMode ? !isAvailable : disabled || !isAvailable}
              className={`solfege-btn ${active ? "selected" : ""}`}
              onClick={() => (isAuditionMode ? onAuditionDegree!(deg) : onSelectDegree(deg))}
            >
              <span className="solfege-deg">{deg}</span>
              <span className="solfege-name">{solfege}</span>
            </button>
          );
        })}
      </div>
      {chromaticDegrees.length > 0 && (
        <div className="solfege-row chromatic">
          {chromaticDegrees.map((deg) => {
            const active = selectedSingle === deg;
            return (
              <button
                key={deg}
                type="button"
                disabled={isAuditionMode ? false : disabled}
                className={`solfege-btn chromatic ${active ? "selected" : ""}`}
                onClick={() => (isAuditionMode ? onAuditionDegree!(deg) : onSelectDegree(deg))}
              >
                <span className="solfege-deg">{deg}</span>
                <span className="solfege-name">{CHROMATIC_LABELS[deg] ?? deg}</span>
              </button>
            );
          })}
        </div>
      )}
      <div className="solfege-hint">
        {isAuditionMode
          ? "提示：已作答，点击任意音级（或按键盘 1–7）可试听对应音符"
          : "提示：可使用键盘 1–7、退格键 (Backspace)、回车键 (Enter) 快捷作答"}
      </div>
    </div>
  );
}

interface DegreeSequenceStripProps {
  targetLength: number;
  entered: string[];
  answer?: string[];
  submitted: boolean;
  onUndo: () => void;
  onClear: () => void;
}

export function DegreeSequenceStrip({
  targetLength,
  entered,
  answer,
  submitted,
  onUndo,
  onClear,
}: DegreeSequenceStripProps) {
  const slots = Array.from({ length: targetLength }, (_, i) => i);

  return (
    <div className="sequence-strip-wrap">
      <div className="sequence-strip">
        {slots.map((idx) => {
          const val = entered[idx] ?? "?";
          const ans = answer?.[idx];
          let cls = "seq-slot";
          if (entered[idx]) cls += " filled";
          if (submitted && ans !== undefined) {
            cls += val === ans ? " correct" : " incorrect";
          }
          return (
            <div key={idx} className={cls}>
              <span className="seq-val">{val}</span>
              {submitted && ans !== undefined && val !== ans && (
                <span className="seq-expected">{ans}</span>
              )}
            </div>
          );
        })}
      </div>
      {!submitted && (
        <div className="sequence-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onUndo}
            disabled={entered.length === 0}
          >
            撤销
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onClear}
            disabled={entered.length === 0}
          >
            清空
          </button>
        </div>
      )}
    </div>
  );
}

const WHITE_KEYS: { pc: string; midi: number }[] = [
  { pc: "C", midi: 60 },
  { pc: "D", midi: 62 },
  { pc: "E", midi: 64 },
  { pc: "F", midi: 65 },
  { pc: "G", midi: 67 },
  { pc: "A", midi: 69 },
  { pc: "B", midi: 71 },
];

const BLACK_KEYS: { pc: string; midi: number; leftPercent: number }[] = [
  { pc: "Db", midi: 61, leftPercent: 10.2 },
  { pc: "Eb", midi: 63, leftPercent: 24.5 },
  { pc: "Gb", midi: 66, leftPercent: 53.0 },
  { pc: "Ab", midi: 68, leftPercent: 67.3 },
  { pc: "Bb", midi: 70, leftPercent: 81.6 },
];

function samePitchClass(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  return Tonal.Note.chroma(a) === Tonal.Note.chroma(b);
}

interface MiniPianoKeyboardProps {
  selectedPitchClass: string | null;
  answerPitchClass?: string;
  submitted: boolean;
  onSelectKey: (pc: string, midi: number) => void;
}

export function MiniPianoKeyboard({
  selectedPitchClass,
  answerPitchClass,
  submitted,
  onSelectKey,
}: MiniPianoKeyboardProps) {
  const getClass = (pc: string, base: string) => {
    let cls = base;
    if (samePitchClass(selectedPitchClass, pc)) cls += " selected";
    if (submitted && answerPitchClass) {
      if (samePitchClass(answerPitchClass, pc)) cls += " correct";
      else if (samePitchClass(selectedPitchClass, pc)) cls += " incorrect";
    }
    return cls;
  };

  return (
    <div className="piano-kb">
      <div className="piano-whites">
        {WHITE_KEYS.map((k) => (
          <button
            key={k.pc}
            type="button"
            className={getClass(k.pc, "piano-white-key")}
            onClick={() => onSelectKey(k.pc, k.midi)}
          >
            <span>{k.pc}</span>
          </button>
        ))}
      </div>
      {BLACK_KEYS.map((k) => (
        <button
          key={k.pc}
          type="button"
          style={{ left: `${k.leftPercent}%` }}
          className={getClass(k.pc, "piano-black-key")}
          onClick={() => onSelectKey(k.pc, k.midi)}
        >
          <span>{k.pc}</span>
        </button>
      ))}
    </div>
  );
}
