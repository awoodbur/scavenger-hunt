import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { ErrorNote, Spinner, StatusBadge } from '../../components/ui';
import type { SessionRow } from '../../lib/types';

export default function HistoryPage() {
  // Embed team ids, not teams(count): hosts only have column-level SELECT on teams (token_hash is
  // withheld), and PostgREST's embedded count can touch every column, which fails with 42501.
  const [rows, setRows] = useState<(SessionRow & { teams: { id: string }[] })[] | null>(null);
  const [showPlaytests, setShowPlaytests] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('sessions').select('*, teams(id)').order('created_at', { ascending: false }).limit(200);
    if (error) setError(error.message);
    else setRows(data as never);
  }, []);
  useEffect(() => {
    const t = window.setTimeout(load, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const remove = async (id: string) => {
    const { error } = await supabase.from('sessions').delete().eq('id', id);
    if (error) setError(error.message);
    else void load();
  };

  const shown = (rows ?? []).filter((r) => showPlaytests || !r.is_preview);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl font-extrabold">Games</h1>
          <p className="mt-1 text-ink-soft">Every game you've launched, with its results.</p>
        </div>
        <label className="flex items-center gap-2 text-ink-soft">
          <input type="checkbox" className="size-4 accent-moss" checked={showPlaytests} onChange={(e) => setShowPlaytests(e.target.checked)} />
          Show playtests
        </label>
      </div>
      <div className="mt-4">
        <ErrorNote>{error}</ErrorNote>
      </div>
      {rows === null ? (
        <div className="mt-16 flex justify-center text-moss">
          <Spinner className="size-6" />
        </div>
      ) : shown.length === 0 ? (
        <div className="mt-6 rounded-3xl border-2 border-dashed border-ink/15 px-6 py-14 text-center">
          <h2 className="font-display text-2xl font-bold">No games yet</h2>
          <p className="mt-2 text-ink-soft">Open a hunt and choose Launch game to start one.</p>
          <Link to="/host" className="mt-4 inline-block font-bold text-moss hover:underline">
            Go to your hunts
          </Link>
        </div>
      ) : (
        <ul className="mt-6 grid gap-2">
          {shown.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-4 rounded-2xl bg-white px-5 py-3.5 ring-1 ring-ink/10">
              <Link to={`/host/sessions/${s.id}`} className="min-w-0 flex-1 basis-60">
                <span className="block truncate font-display text-lg font-bold hover:text-moss">{s.title}</span>
                <span className="text-sm text-ink-soft">
                  {new Date(s.created_at).toLocaleString()}, {s.teams.length} teams, code {s.join_code}
                  {s.is_preview && ', playtest'}
                </span>
              </Link>
              <StatusBadge status={s.status} />
              {(s.status === 'finished' || s.status === 'cancelled') && (
                <button onClick={() => remove(s.id)} className="rounded-lg px-2 py-1 text-sm font-bold text-ink-soft hover:bg-ink/5 hover:text-[#b3261e]">
                  Delete
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
