import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { loadHunt } from '../../lib/hunts';
import { supabase } from '../../lib/supabase';
import { createSession, friendlyError } from '../../lib/api';
import { TEAM_COLORS } from '../../lib/format';
import { Button, ErrorNote, Field, Input, Spinner } from '../../components/ui';
import type { Hunt, OrderMode, Puzzle, SessionConfig, TeamConfig } from '../../lib/types';

const DEFAULT_NAMES = ['Red Foxes', 'Blue Owls', 'Green Frogs', 'Gold Bees', 'Purple Bats', 'Pink Flamingos', 'Teal Otters', 'Brown Bears'];
const MODES: { value: OrderMode; label: string }[] = [
  { value: 'forward', label: 'In order' },
  { value: 'reverse', label: 'Reverse' },
  { value: 'random', label: 'Shuffled' },
  { value: 'custom', label: 'Custom' },
];

function defaultTeam(i: number): TeamConfig {
  return { name: DEFAULT_NAMES[i % DEFAULT_NAMES.length], color: TEAM_COLORS[i % TEAM_COLORS.length], order_mode: i % 2 ? 'reverse' : 'forward' };
}

export default function LaunchPage() {
  const { huntId } = useParams();
  const navigate = useNavigate();
  const [hunt, setHunt] = useState<Hunt | null>(null);
  const [puzzles, setPuzzles] = useState<Puzzle[]>([]);
  const [cfg, setCfg] = useState<SessionConfig | null>(null);
  const [saveDefaults, setSaveDefaults] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!huntId) return;
    loadHunt(huntId)
      .then(({ hunt, puzzles }) => {
        setHunt(hunt);
        setPuzzles(puzzles);
        const s = hunt.settings;
        const n = puzzles.length;
        const teams = (s.teams?.length ? s.teams : [defaultTeam(0), defaultTeam(1)]).map((t) => ({
          ...t,
          custom_order: t.custom_order?.length === n ? t.custom_order : Array.from({ length: n }, (_, i) => i),
        }));
        setCfg({
          teams,
          hints_enabled: s.hints_enabled ?? true,
          hint_penalty_seconds: s.hint_penalty_seconds ?? 60,
          wrong_penalty_seconds: s.wrong_penalty_seconds ?? 0,
        });
      })
      .catch((e) => setError(e.message));
  }, [huntId]);

  if (error && !cfg) return <ErrorNote>{error}</ErrorNote>;
  if (!hunt || !cfg)
    return (
      <div className="mt-16 flex justify-center text-moss">
        <Spinner className="size-6" />
      </div>
    );

  const setTeam = (i: number, patch: Partial<TeamConfig>) =>
    setCfg({ ...cfg, teams: cfg.teams.map((t, j) => (j === i ? { ...t, ...patch } : t)) });

  const launch = async () => {
    setBusy(true);
    setError('');
    try {
      const teams = cfg.teams.map((t) => ({ ...t, name: t.name.trim(), custom_order: t.order_mode === 'custom' ? t.custom_order : undefined }));
      const config = { ...cfg, teams };
      if (saveDefaults) {
        await supabase
          .from('hunts')
          .update({ settings: { teams, hints_enabled: cfg.hints_enabled, hint_penalty_seconds: cfg.hint_penalty_seconds, wrong_penalty_seconds: cfg.wrong_penalty_seconds } })
          .eq('id', hunt.id);
      }
      const id = await createSession(hunt.id, config);
      navigate(`/host/sessions/${id}`);
    } catch (e) {
      setError(friendlyError(e));
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl">
      <Link to={`/host/hunts/${hunt.id}`} className="text-sm font-bold text-ink-soft hover:text-ink">
        ‹ Back to editor
      </Link>
      <h1 className="mt-1 font-display text-4xl font-extrabold">Launch {hunt.title}</h1>
      <p className="mt-1 text-ink-soft">
        {puzzles.length} puzzles. Launching opens a lobby. The game is frozen as it is now, so later edits won't change it.
      </p>

      <section className="mt-8">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-2xl font-bold">Teams</h2>
          <span className="text-sm text-ink-soft">{cfg.teams.length} of 20</span>
        </div>
        <ul className="mt-3 grid gap-3">
          {cfg.teams.map((t, i) => (
            <li key={i} className="rounded-2xl bg-white p-4 ring-1 ring-ink/10" style={{ borderLeft: `6px solid ${t.color}` }}>
              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-48 flex-1">
                  <Field label="Name">
                    <Input value={t.name} maxLength={40} onChange={(e) => setTeam(i, { name: e.target.value })} />
                  </Field>
                </div>
                <div>
                  <span className="mb-1.5 block text-sm font-bold">Color</span>
                  <div className="flex flex-wrap gap-1.5">
                    {TEAM_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setTeam(i, { color: c })}
                        aria-label={`Color ${c}`}
                        aria-pressed={t.color === c}
                        className={`size-8 rounded-full transition ${t.color === c ? 'ring-3 ring-ink ring-offset-2' : 'hover:scale-110'}`}
                        style={{ background: c }}
                      />
                    ))}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={cfg.teams.length === 1}
                  onClick={() => setCfg({ ...cfg, teams: cfg.teams.filter((_, j) => j !== i) })}
                >
                  Remove
                </Button>
              </div>
              <div className="mt-4">
                <span className="mb-1.5 block text-sm font-bold">Puzzle order</span>
                <div className="flex flex-wrap gap-1.5" role="radiogroup">
                  {MODES.map((m) => (
                    <button
                      key={m.value}
                      role="radio"
                      aria-checked={t.order_mode === m.value}
                      onClick={() => setTeam(i, { order_mode: m.value })}
                      className={`rounded-full px-3.5 py-1.5 text-sm font-bold ring-1 ${
                        t.order_mode === m.value ? 'bg-ink text-white ring-ink' : 'ring-ink/15 hover:ring-ink/40'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                {t.order_mode === 'custom' && (
                  <CustomOrder puzzles={puzzles} order={t.custom_order!} onChange={(custom_order) => setTeam(i, { custom_order })} />
                )}
              </div>
            </li>
          ))}
        </ul>
        <Button
          variant="secondary"
          className="mt-3"
          disabled={cfg.teams.length >= 20}
          onClick={() =>
            setCfg({ ...cfg, teams: [...cfg.teams, { ...defaultTeam(cfg.teams.length), custom_order: puzzles.map((_, i) => i) }] })
          }
        >
          Add team
        </Button>
      </section>

      <section className="mt-10 rounded-2xl bg-white p-5 ring-1 ring-ink/10">
        <h2 className="font-display text-2xl font-bold">Scoring</h2>
        <p className="mt-1 text-ink-soft">Final time is the trail time plus penalties. Fastest final time wins.</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <label className="flex items-center gap-3 sm:col-span-3">
            <input
              type="checkbox"
              className="size-5 accent-moss"
              checked={cfg.hints_enabled}
              onChange={(e) => setCfg({ ...cfg, hints_enabled: e.target.checked })}
            />
            <span className="font-bold">Allow hints</span>
          </label>
          <Field label="Seconds added per hint">
            <Input
              type="number"
              min={0}
              max={3600}
              disabled={!cfg.hints_enabled}
              value={cfg.hint_penalty_seconds}
              onChange={(e) => setCfg({ ...cfg, hint_penalty_seconds: Math.max(0, Math.min(3600, Number(e.target.value) || 0)) })}
            />
          </Field>
          <Field label="Seconds added per wrong code">
            <Input
              type="number"
              min={0}
              max={3600}
              value={cfg.wrong_penalty_seconds}
              onChange={(e) => setCfg({ ...cfg, wrong_penalty_seconds: Math.max(0, Math.min(3600, Number(e.target.value) || 0)) })}
            />
          </Field>
        </div>
      </section>

      <div className="mt-8 flex flex-wrap items-center gap-4">
        <Button size="lg" busy={busy} onClick={launch} disabled={cfg.teams.some((t) => !t.name.trim())}>
          Open lobby
        </Button>
        <label className="flex items-center gap-2 text-ink-soft">
          <input type="checkbox" className="size-4 accent-moss" checked={saveDefaults} onChange={(e) => setSaveDefaults(e.target.checked)} />
          Remember these settings for next time
        </label>
      </div>
      <div className="mt-4">
        <ErrorNote>{error}</ErrorNote>
      </div>
    </div>
  );
}

function CustomOrder({ puzzles, order, onChange }: { puzzles: Puzzle[]; order: number[]; onChange: (o: number[]) => void }) {
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  return (
    <ol className="mt-3 grid gap-1">
      {order.map((idx, i) => (
        <li key={idx} className="flex items-center gap-2 rounded-lg bg-chalk px-2 py-1">
          <span className="w-6 text-center font-display font-bold text-ink-soft">{i + 1}</span>
          <span className="min-w-0 flex-1 truncate">{puzzles[idx]?.title || `Puzzle ${idx + 1}`}</span>
          <button className="grid size-8 place-items-center rounded-md hover:bg-ink/10 disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">
            ↑
          </button>
          <button
            className="grid size-8 place-items-center rounded-md hover:bg-ink/10 disabled:opacity-30"
            disabled={i === order.length - 1}
            onClick={() => move(i, 1)}
            aria-label="Move down"
          >
            ↓
          </button>
        </li>
      ))}
    </ol>
  );
}
