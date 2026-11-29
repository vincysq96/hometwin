import { useId, useState } from 'react';

/** Parses user input accepting both "2.5" and "2,5". Returns undefined when not a finite number. */
export function parseNumber(raw: string): number | undefined {
  const v = Number(raw.trim().replace(',', '.'));
  return raw.trim() !== '' && Number.isFinite(v) ? v : undefined;
}

/**
 * Numeric input that commits on Enter or blur; invalid input reverts to the current value.
 * While the user types, a local draft is shown; otherwise the prop value, so undo/redo and other
 * views changing the same value are reflected without effects.
 */
export function NumberField({
  label,
  value,
  onCommit,
  min,
  max,
  disabled,
}: {
  label: string;
  value: number;
  onCommit: (v: number) => void;
  min?: number;
  max?: number;
  disabled?: boolean;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const v = parseNumber(draft);
    setDraft(null);
    if (v === undefined || (min !== undefined && v < min) || (max !== undefined && v > max)) return;
    if (v !== value) onCommit(v);
  };
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        inputMode="decimal"
        value={draft ?? String(value)}
        disabled={disabled}
        onChange={(e) => {
          setDraft(e.target.value);
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') setDraft(null);
        }}
      />
    </div>
  );
}

export function TextField({
  label,
  value,
  onCommit,
  maxLength = 120,
}: {
  label: string;
  value: string;
  onCommit: (v: string) => void;
  maxLength?: number;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const v = draft.trim();
    setDraft(null);
    if (v && v !== value) onCommit(v);
  };
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        value={draft ?? value}
        maxLength={maxLength}
        onChange={(e) => {
          setDraft(e.target.value);
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') setDraft(null);
        }}
      />
    </div>
  );
}
