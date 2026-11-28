import { useState, type FormEvent } from 'react';
import { Button } from './ui';

const clean = (s: string) => s.replace(/[^a-z0-9]/gi, '').toUpperCase();

export function CodeEntry({ initial = '', busy, onSubmit }: { initial?: string; busy?: boolean; onSubmit: (code: string) => void }) {
  const [code, setCode] = useState(initial);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (clean(code).length >= 4) onSubmit(clean(code));
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <label htmlFor="join-code" className="text-lg text-white/85">
        Join code from your host
      </label>
      <input
        id="join-code"
        value={code}
        onChange={(e) => setCode(clean(e.target.value).slice(0, 8))}
        autoCapitalize="characters"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        placeholder="ABC234"
        className="h-20 w-full rounded-2xl bg-night-deep/70 text-center font-display text-5xl font-bold tracking-[0.25em] text-lantern ring-2 ring-white/15 placeholder:text-white/15 focus:ring-lantern focus:outline-none"
      />
      <Button variant="lantern" size="lg" busy={busy} disabled={clean(code).length < 4}>
        Find my hunt
      </Button>
    </form>
  );
}
