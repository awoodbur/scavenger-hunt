import { useEffect, useMemo, useRef } from 'react';

/** Full-screen "stop unlocked" moment: a lantern pops, a ring of light expands, embers scatter. */
export function UnlockBurst({ final, stop, onDone }: { final: boolean; stop: number; onDone: () => void }) {
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);
  useEffect(() => {
    navigator.vibrate?.(final ? [60, 40, 120] : 50);
    const t = window.setTimeout(() => done.current(), final ? 1900 : 1300);
    return () => window.clearTimeout(t);
  }, [final]);

  const embers = useMemo(
    () =>
      Array.from({ length: final ? 28 : 16 }, (_, i) => {
        const angle = (i / (final ? 28 : 16)) * Math.PI * 2 + (i % 3) * 0.2;
        const dist = 110 + ((i * 37) % 90);
        return { dx: Math.cos(angle) * dist, dy: Math.sin(angle) * dist, delay: (i % 5) * 40, size: 6 + (i % 4) * 2 };
      }),
    [final],
  );

  return (
    <div role="status" aria-live="assertive" className="fixed inset-0 z-50 grid place-items-center bg-night-deep/80 backdrop-blur-sm">
      <div className="relative grid place-items-center">
        <span className="animate-unlock-ring absolute size-40 rounded-full border-4 border-lantern" />
        <span className="animate-unlock-ring absolute size-40 rounded-full border-2 border-lantern-soft [animation-delay:150ms]" />
        {embers.map((e, i) => (
          <span
            key={i}
            className="animate-ember absolute rounded-full bg-lantern"
            style={{ width: e.size, height: e.size, ['--dx' as string]: `${e.dx}px`, ['--dy' as string]: `${e.dy}px`, animationDelay: `${e.delay}ms` }}
          />
        ))}
        <div className="animate-unlock-pop flex flex-col items-center">
          <img src="/lantern.svg" alt="" className="size-28 drop-shadow-[0_0_40px_rgb(255_182_39/0.8)]" />
          <p className="mt-5 font-display text-4xl font-extrabold text-white">{final ? 'Trail complete!' : 'Unlocked!'}</p>
          <p className="mt-1 text-lg text-lantern-soft">{final ? 'Every lantern is lit.' : `Stop ${stop} found. Next clue coming up.`}</p>
        </div>
      </div>
    </div>
  );
}
