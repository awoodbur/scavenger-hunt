import { useState, type KeyboardEvent } from 'react';

/** Chip input for accepted answers. Enter or comma adds; matching ignores case and extra spaces. */
export function AnswersInput({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const a = draft.trim().replace(/\s+/g, ' ');
    if (a && !value.some((v) => v.toLowerCase() === a.toLowerCase())) onChange([...value, a]);
    setDraft('');
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      add();
    } else if (e.key === 'Backspace' && !draft && value.length) onChange(value.slice(0, -1));
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-white p-2 ring-1 ring-ink/15 focus-within:ring-2 focus-within:ring-moss">
      {value.map((a) => (
        <span key={a} className="inline-flex items-center gap-1 rounded-lg bg-lantern-soft py-1 pr-1 pl-2.5 font-bold text-[#5c3f00]">
          {a}
          <button
            type="button"
            onClick={() => onChange(value.filter((v) => v !== a))}
            className="grid size-6 place-items-center rounded-md hover:bg-black/10"
            aria-label={`Remove ${a}`}
          >
            ×
          </button>
        </span>
      ))}
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKey}
        onBlur={add}
        maxLength={200}
        placeholder={value.length ? 'Add another' : 'Type a code, press Enter'}
        className="min-w-40 flex-1 bg-transparent px-1.5 py-1 outline-none placeholder:text-ink-soft/60"
        aria-label="Add accepted answer"
      />
    </div>
  );
}
