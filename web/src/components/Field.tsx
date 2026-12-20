import { useState, type ReactNode } from 'react';
import { cx } from '../lib/format';

export function Field({
  label,
  htmlFor,
  hint,
  error,
  optional,
  children,
  className,
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  error?: string;
  optional?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="field-label">
        {label}
        {optional ? <span className="ml-1.5 font-normal normal-case tracking-normal text-ink-faint">optional</span> : null}
      </label>
      {children}
      {error ? (
        <p id={htmlFor ? `${htmlFor}-error` : undefined} role="alert" className="mt-1.5 text-sm text-danger">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1.5 text-[13px] leading-snug text-ink-faint">{hint}</p>
      ) : null}
    </div>
  );
}

/** Chips + inline text input: Enter or comma commits, Backspace removes the last chip. */
export function TagInput({
  id,
  values,
  onChange,
  placeholder,
  max = 25,
  invalid = false,
  describedBy,
}: {
  id: string;
  values: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  max?: number;
  invalid?: boolean;
  describedBy?: string;
}) {
  const [text, setText] = useState('');

  const commit = (raw: string) => {
    const parts = raw
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length === 0) {
      setText('');
      return;
    }
    const next = [...values];
    for (const part of parts) {
      if (part.length > 40 || next.length >= max) continue;
      if (next.some((value) => value.toLowerCase() === part.toLowerCase())) continue;
      next.push(part);
    }
    onChange(next);
    setText('');
  };

  return (
    <div
      className={cx(
        'flex flex-wrap items-center gap-1.5 rounded-xl border bg-paper-2 px-2.5 py-2 transition focus-within:border-rust focus-within:ring-2 focus-within:ring-rust/20',
        invalid ? 'border-danger/60' : 'border-line',
      )}
    >
      {values.map((value) => (
        <span key={value} className="inline-flex items-center gap-1 rounded-full border border-line bg-paper px-2.5 py-1 text-xs font-medium text-ink">
          {value}
          <button
            type="button"
            aria-label={`Remove ${value}`}
            onClick={() => onChange(values.filter((item) => item !== value))}
            className="ml-0.5 rounded-full text-ink-faint transition hover:text-rust"
          >
            <svg viewBox="0 0 24 24" width={11} height={11} fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </span>
      ))}
      <input
        id={id}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ',') {
            event.preventDefault();
            commit(text);
          } else if (event.key === 'Backspace' && !text && values.length > 0) {
            onChange(values.slice(0, -1));
          }
        }}
        onBlur={() => {
          if (text.trim()) commit(text);
        }}
        placeholder={values.length === 0 ? placeholder : 'Add another…'}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        autoComplete="off"
        className="min-w-[8rem] flex-1 bg-transparent px-1.5 py-1 text-[15px] text-ink outline-none placeholder:text-ink-faint/80"
      />
    </div>
  );
}
