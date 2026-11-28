import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { ApiError, friendlyError, getPlayerState, revealHint, submitAnswer } from '../../lib/api';
import { clearToken, getToken } from '../../lib/playerToken';
import { serverOffsetMs, useSessionSignal } from '../../lib/realtime';
import { formatDuration, formatPenalty, sanitizeHtml } from '../../lib/format';
import type { PlayerState, Standing } from '../../lib/types';
import { Trail } from '../../components/Trail';
import { Button, Modal, Spinner } from '../../components/ui';
import { UnlockBurst } from '../../components/UnlockBurst';

type Feedback = { kind: 'wrong' | 'limit' | 'info'; text: string } | null;

function useElapsed(state: PlayerState | null, offset: number) {
  const [now, setNow] = useState(() => Date.now());
  const running = state?.session.status === 'active' && !state.team.finished_at && state.session.started_at;
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [running]);
  if (!state) return 0;
  if (!running) return state.team.elapsed_seconds;
  return Math.max(0, (now + offset - Date.parse(state.session.started_at!)) / 1000);
}

export default function PlayPage() {
  const [token] = useState(getToken);
  const [state, setState] = useState<PlayerState | null>(null);
  const [offset, setOffset] = useState(0);
  const [lost, setLost] = useState(false);
  const [netError, setNetError] = useState('');
  const latest = useRef(0);

  const paused = useRef(false); // true while a submission/unlock animation owns the state

  const apply = useCallback((s: PlayerState) => {
    setState(s);
    setOffset(serverOffsetMs(s.server_now));
    setNetError('');
  }, []);

  // Mutation responses win over any poll that was already in flight.
  const applyMutation = useCallback(
    (s: PlayerState) => {
      latest.current++;
      apply(s);
    },
    [apply],
  );
  const setPaused = useCallback((p: boolean) => {
    paused.current = p;
  }, []);

  const refresh = useCallback(async () => {
    if (!token) return;
    const ticket = ++latest.current;
    try {
      const s = await getPlayerState(token);
      if (ticket === latest.current && !paused.current) apply(s);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'invalid_token') {
        clearToken();
        setLost(true);
      } else setNetError('Reconnecting…');
    }
  }, [token, apply]);

  useEffect(() => {
    const t = window.setTimeout(refresh, 0);
    return () => window.clearTimeout(t);
  }, [refresh]);
  useSessionSignal(state?.session.id, refresh, state?.session.status === 'lobby' ? 5000 : 15000);

  const elapsed = useElapsed(state, offset);

  if (!token) return <Navigate to="/join" replace />;
  if (lost)
    return (
      <Shell>
        <div className="mt-20 text-center">
          <h1 className="font-display text-3xl font-bold">This phone is no longer linked to a team</h1>
          <p className="mx-auto mt-3 max-w-xs text-white/75">Your host may have moved your team to another phone. Join again with the code.</p>
          <Link to="/join" className="mt-8 inline-block rounded-2xl bg-lantern px-6 py-4 font-bold text-night-deep">
            Join a hunt
          </Link>
        </div>
      </Shell>
    );
  if (!state)
    return (
      <Shell>
        <div className="mt-32 flex flex-col items-center gap-4 text-lantern">
          <Spinner className="size-8" />
          {netError && <p className="text-white/70">{netError}</p>}
        </div>
      </Shell>
    );

  return (
    <Shell>
      <Header state={state} elapsed={elapsed} />
      {netError && <p className="mt-2 text-center text-sm text-lantern-soft">{netError}</p>}
      {state.session.status === 'lobby' && <Lobby state={state} />}
      {state.session.status === 'cancelled' && (
        <Notice title="This game was cancelled" body="Your host stopped the game. Thanks for playing." />
      )}
      {state.session.status === 'active' && state.puzzle && (
        <Clue key={state.puzzle.step} token={token} state={state} onState={applyMutation} onPause={setPaused} />
      )}
      {(state.session.status === 'finished' || state.team.finished_at) && state.session.status !== 'cancelled' && (
        <Results state={state} />
      )}
      {state.session.status !== 'lobby' && <Rivals state={state} />}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="night-world px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
      <div className="mx-auto max-w-lg">{children}</div>
    </main>
  );
}

function Header({ state, elapsed }: { state: PlayerState; elapsed: number }) {
  const { team, session } = state;
  return (
    <header>
      <div className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2.5 rounded-full bg-night-deep/60 py-1.5 pr-4 pl-1.5 ring-1 ring-white/10">
          <span className="size-7 shrink-0 rounded-full" style={{ background: team.color }} />
          <span className="truncate font-display font-bold">{team.name}</span>
        </span>
        <span className="text-right">
          <span className="block font-display text-2xl font-bold tabular-nums" aria-label="Elapsed time">
            {formatDuration(elapsed)}
          </span>
          {team.penalty_seconds > 0 && (
            <span className="block text-sm text-lantern-soft">{formatPenalty(team.penalty_seconds)} penalty</span>
          )}
        </span>
      </div>
      <div className="mt-5">
        <Trail total={session.puzzle_count} solved={team.solved} />
        <p className="mt-1 text-center text-sm text-white/65">
          {team.solved} of {session.puzzle_count} stops found
        </p>
      </div>
    </header>
  );
}

function Lobby({ state }: { state: PlayerState }) {
  return (
    <section className="mt-12 text-center">
      <div className="mx-auto grid size-28 place-items-center rounded-full bg-lantern/15 ring-1 ring-lantern/30">
        <img src="/lantern.svg" alt="" className="size-16 animate-flicker" />
      </div>
      <h1 className="mt-6 font-display text-4xl font-extrabold">You're in</h1>
      <p className="mx-auto mt-2 max-w-xs text-lg text-white/75">
        {state.session.title} starts when your host gives the signal. Keep this screen open.
      </p>
      <h2 className="mt-10 mb-3 text-left font-bold text-white/80">Teams on the trail</h2>
      <ul className="grid gap-2 text-left">
        {state.teams.map((t) => (
          <li key={t.id} className="flex items-center gap-3 rounded-xl bg-night-soft/70 px-4 py-3">
            <span className="size-4 rounded-full" style={{ background: t.color }} />
            <span className="font-bold">{t.name}</span>
            {t.is_me && <span className="ml-auto text-sm text-lantern">you</span>}
          </li>
        ))}
      </ul>
      <HowItWorks state={state} />
    </section>
  );
}

function HowItWorks({ state }: { state: PlayerState }) {
  const s = state.session;
  return (
    <div className="mt-8 rounded-2xl bg-night-deep/50 p-5 text-left text-white/80 ring-1 ring-white/10">
      <p>Each clue leads to a hidden card. Type the code on that card to unlock the next clue.</p>
      {s.hints_enabled && s.hint_penalty_seconds > 0 && <p className="mt-2">Hints are available and add {formatPenalty(s.hint_penalty_seconds)} each.</p>}
      {s.wrong_penalty_seconds > 0 && <p className="mt-2">Wrong codes add {formatPenalty(s.wrong_penalty_seconds)} each, so guess carefully.</p>}
    </div>
  );
}

function Notice({ title, body }: { title: string; body: string }) {
  return (
    <section className="mt-14 text-center">
      <h1 className="font-display text-3xl font-bold">{title}</h1>
      <p className="mt-2 text-white/75">{body}</p>
    </section>
  );
}

function Clue({
  token,
  state,
  onState,
  onPause,
}: {
  token: string;
  state: PlayerState;
  onState: (s: PlayerState) => void;
  onPause: (p: boolean) => void;
}) {
  const puzzle = state.puzzle!;
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [shakeKey, setShakeKey] = useState(0);
  const [hintOpen, setHintOpen] = useState(false);
  const [hintBusy, setHintBusy] = useState(false);
  const [burst, setBurst] = useState<{ final: boolean; next: PlayerState } | null>(null);
  const [retryUntil, setRetryUntil] = useState(0);
  const [waitSecs, setWaitSecs] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const s = state.session;

  useEffect(() => {
    if (!retryUntil) return;
    const tick = () => {
      const left = Math.ceil((retryUntil - Date.now()) / 1000);
      if (left <= 0) {
        setRetryUntil(0);
        setWaitSecs(0);
        setFeedback(null);
      } else setWaitSecs(left);
    };
    const first = window.setTimeout(tick, 0);
    const t = window.setInterval(tick, 500);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(t);
    };
  }, [retryUntil]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!answer.trim() || busy || retryUntil) return;
    setBusy(true);
    setFeedback(null);
    onPause(true);
    let celebrating = false;
    try {
      const res = await submitAnswer(token, puzzle.step, answer);
      if (res.result === 'correct') {
        celebrating = true; // polls stay paused until the unlock animation hands over the new state
        setBurst({ final: !!res.state.team.finished_at, next: res.state });
        return;
      }
      if (res.result === 'incorrect') {
        setShakeKey((k) => k + 1);
        setFeedback({
          kind: 'wrong',
          text: s.wrong_penalty_seconds > 0 ? `Not quite. That one cost ${formatPenalty(s.wrong_penalty_seconds)}.` : 'Not quite. Check the card and try again.',
        });
        inputRef.current?.select();
      } else if (res.result === 'rate_limited') {
        setRetryUntil(Date.now() + (res.retry_after ?? 10) * 1000);
        setFeedback({ kind: 'limit', text: 'Too many guesses. Take a breath.' });
      }
      onState(res.state); // stale / finished / not_active also land here
    } catch (err) {
      setFeedback({ kind: 'info', text: friendlyError(err) });
    } finally {
      setBusy(false);
      if (!celebrating) onPause(false);
    }
  };

  useEffect(() => () => onPause(false), [onPause]);

  const takeHint = async () => {
    setHintBusy(true);
    try {
      const res = await revealHint(token, puzzle.step);
      onState(res.state);
      setHintOpen(false);
    } catch (err) {
      setFeedback({ kind: 'info', text: friendlyError(err) });
    } finally {
      setHintBusy(false);
    }
  };

  return (
    <section className="mt-6" style={{ perspective: '900px' }}>
      {burst && <UnlockBurst final={burst.final} stop={puzzle.step + 1} onDone={() => {
            onPause(false);
            onState(burst.next);
          }}
        />}

      <article className="animate-card-rise rounded-[1.75rem] bg-[#fbf7ec] p-6 text-ink shadow-[0_20px_60px_rgb(0_0_0/0.35)] ring-1 ring-black/5">
        <p className="font-display font-bold text-moss">Clue {puzzle.step + 1}</p>
        <h1 className="mt-1 font-display text-3xl leading-tight font-extrabold">{puzzle.title || 'Untitled clue'}</h1>
        {puzzle.image_url && (
          <img src={puzzle.image_url} alt="" className="mt-4 max-h-80 w-full rounded-2xl bg-ink/5 object-contain" />
        )}
        <div className="prose-clue mt-4 text-lg leading-relaxed" dangerouslySetInnerHTML={{ __html: sanitizeHtml(puzzle.content) }} />

        {puzzle.hint && (
          <div className="mt-5 rounded-2xl bg-lantern-soft/70 p-4 ring-1 ring-lantern/40">
            <p className="font-bold text-[#7a5300]">Hint</p>
            <p className="mt-1 text-ink">{puzzle.hint}</p>
          </div>
        )}
      </article>

      <form onSubmit={submit} className="mt-5">
        <label htmlFor="answer" className="mb-2 block font-bold text-white/85">
          Code from the card
        </label>
        <div key={shakeKey} className={shakeKey ? 'animate-shake' : ''}>
          <input
            id="answer"
            ref={inputRef}
            value={answer}
            onChange={(e) => {
              setAnswer(e.target.value);
              if (feedback?.kind === 'wrong') setFeedback(null);
            }}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={200}
            enterKeyHint="go"
            placeholder="Type the code"
            className={`h-16 w-full rounded-2xl bg-night-deep/70 px-5 font-display text-2xl font-bold text-white ring-2 placeholder:font-sans placeholder:text-lg placeholder:font-normal placeholder:text-white/35 focus:outline-none ${
              feedback?.kind === 'wrong' ? 'ring-coral' : 'ring-white/15 focus:ring-lantern'
            }`}
          />
        </div>
        <p aria-live="polite" className={`min-h-7 pt-2 font-medium ${feedback?.kind === 'wrong' ? 'text-coral' : 'text-lantern-soft'}`}>
          {feedback?.text}
          {waitSecs > 0 && ` Try again in ${waitSecs}s.`}
        </p>
        <Button variant="lantern" size="lg" className="w-full" busy={busy} disabled={!answer.trim() || waitSecs > 0}>
          Unlock
        </Button>
      </form>

      {puzzle.has_hint && !puzzle.hint && (
        <button
          onClick={() => setHintOpen(true)}
          className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl font-bold text-white/80 ring-1 ring-white/15 hover:bg-white/5"
        >
          Need a hint?
          <span className="text-sm font-normal text-white/60">({formatPenalty(s.hint_penalty_seconds)})</span>
        </button>
      )}

      <Modal open={hintOpen} onClose={() => setHintOpen(false)} title="Reveal the hint?">
        <p className="text-lg text-ink-soft">
          {s.hint_penalty_seconds > 0
            ? `This adds ${formatPenalty(s.hint_penalty_seconds).slice(1)} to your final time. It can't be undone.`
            : 'Hints are free in this game.'}
        </p>
        <div className="mt-6 flex gap-3">
          <Button variant="secondary" className="flex-1" onClick={() => setHintOpen(false)}>
            Keep trying
          </Button>
          <Button className="flex-1" busy={hintBusy} onClick={takeHint}>
            Reveal hint
          </Button>
        </div>
      </Modal>
    </section>
  );
}

function ordinal(n: number) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function Results({ state }: { state: PlayerState }) {
  const mine = state.standings.find((s) => s.team_id === state.team.id);
  const over = state.session.status === 'finished';
  const won = over && mine?.rank === 1 && mine.finished;
  return (
    <section className="mt-8 text-center">
      <div className="relative mx-auto grid size-32 place-items-center">
        <span className="absolute inset-0 animate-flicker rounded-full bg-lantern/25 blur-xl" />
        <img src="/lantern.svg" alt="" className="relative size-20" />
      </div>
      <h1 className="mt-4 font-display text-[2.6rem] leading-none font-extrabold">
        {won ? 'Your team wins!' : over ? (mine?.finished ? `${ordinal(mine.rank)} place` : 'The hunt is over') : 'Trail complete!'}
      </h1>
      <p className="mt-3 text-lg text-white/75">
        {over ? 'Final standings are in.' : 'Nice work. Hang tight while the other teams finish.'}
      </p>
      {mine?.finished && (
        <dl className="mx-auto mt-6 grid max-w-sm grid-cols-3 gap-2 rounded-2xl bg-night-deep/50 p-4 ring-1 ring-white/10">
          <Stat label="Trail time" value={formatDuration(mine.raw_seconds)} />
          <Stat label="Penalties" value={mine.penalty_seconds ? `+${formatDuration(mine.penalty_seconds)}` : '0:00'} />
          <Stat label="Final" value={formatDuration(mine.total_seconds)} strong />
        </dl>
      )}
      <Standings standings={state.standings} me={state.team.id} total={state.session.puzzle_count} provisional={!over} />
    </section>
  );
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div>
      <dt className="text-sm text-white/60">{label}</dt>
      <dd className={`font-display text-xl font-bold tabular-nums ${strong ? 'text-lantern' : ''}`}>{value}</dd>
    </div>
  );
}

function Standings({ standings, me, total, provisional }: { standings: Standing[]; me: string; total: number; provisional: boolean }) {
  return (
    <div className="mt-8 text-left">
      <h2 className="mb-3 font-bold text-white/80">{provisional ? 'Standings so far' : 'Final standings'}</h2>
      <ol className="grid gap-2">
        {standings.map((s) => (
          <li
            key={s.team_id}
            className={`flex items-center gap-3 rounded-2xl px-4 py-3 ${s.team_id === me ? 'bg-lantern/15 ring-1 ring-lantern/50' : 'bg-night-soft/70'}`}
          >
            <span className="w-7 font-display text-xl font-bold text-white/60">{s.rank}</span>
            <span className="size-4 shrink-0 rounded-full" style={{ background: s.color }} />
            <span className="min-w-0 flex-1 truncate font-bold">{s.name}</span>
            <span className="text-right tabular-nums">
              {s.finished ? (
                <>
                  <span className="block font-display font-bold">{formatDuration(s.total_seconds)}</span>
                  {s.penalty_seconds > 0 && <span className="block text-xs text-white/55">incl. +{formatDuration(s.penalty_seconds)}</span>}
                </>
              ) : (
                <span className="text-white/60">
                  {s.solved}/{total} stops
                </span>
              )}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Rivals({ state }: { state: PlayerState }) {
  const others = state.teams.filter((t) => !t.is_me);
  if (!others.length || state.session.status === 'finished') return null;
  return (
    <section className="mt-10">
      <h2 className="mb-3 font-bold text-white/70">Other teams</h2>
      <ul className="grid gap-3">
        {others.map((t) => (
          <li key={t.id} className="rounded-2xl bg-night-deep/45 px-4 pt-3 pb-2 ring-1 ring-white/5">
            <div className="flex items-center gap-2 text-sm">
              <span className="size-3 rounded-full" style={{ background: t.color }} />
              <span className="font-bold">{t.name}</span>
              <span className="ml-auto text-white/60">{t.finished ? 'Finished' : `${t.solved}/${state.session.puzzle_count}`}</span>
            </div>
            <div className="mt-1">
              <Trail total={state.session.puzzle_count} solved={t.solved} color={t.color} size="sm" />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
