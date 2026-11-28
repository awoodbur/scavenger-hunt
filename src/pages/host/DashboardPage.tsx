import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { createHuntFrom, duplicateHunt, exportHuntById } from '../../lib/hunts';
import { downloadJson, parseHuntImport } from '../../lib/huntIO';
import { Button, ErrorNote, Modal, Spinner } from '../../components/ui';
import type { Hunt } from '../../lib/types';

type HuntRow = Hunt & { puzzles: { count: number }[] };

export default function DashboardPage() {
  const navigate = useNavigate();
  const [hunts, setHunts] = useState<HuntRow[] | null>(null);
  const [view, setView] = useState<'active' | 'archived'>('active');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<HuntRow | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('hunts').select('*, puzzles(count)').order('updated_at', { ascending: false });
    if (error) setError(error.message);
    else setHunts(data as HuntRow[]);
  }, []);
  useEffect(() => {
    const t = window.setTimeout(load, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const create = () =>
    run('new', async () => {
      const { data, error } = await supabase.from('hunts').insert({ title: 'Untitled hunt' }).select('id').single();
      if (error) throw error;
      navigate(`/host/hunts/${data.id}`);
    });

  const importFile = (file: File) =>
    run('import', async () => {
      let json: unknown;
      try {
        json = JSON.parse(await file.text());
      } catch {
        throw new Error('That file is not valid JSON.');
      }
      const id = await createHuntFrom(parseHuntImport(json));
      navigate(`/host/hunts/${id}`);
    });

  const setArchived = (h: HuntRow, archived: boolean) =>
    run(h.id, async () => {
      const { error } = await supabase
        .from('hunts')
        .update({ archived_at: archived ? new Date().toISOString() : null })
        .eq('id', h.id);
      if (error) throw error;
      await load();
    });

  const shown = (hunts ?? []).filter((h) => (view === 'active' ? !h.archived_at : h.archived_at));
  const archivedCount = (hunts ?? []).filter((h) => h.archived_at).length;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl font-extrabold">Your hunts</h1>
          <p className="mt-1 text-ink-soft">Build a hunt once, then run it as many times as you like.</p>
        </div>
        <div className="flex gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void importFile(f);
            }}
          />
          <Button variant="secondary" busy={busy === 'import'} onClick={() => fileRef.current?.click()}>
            Import JSON
          </Button>
          <Button busy={busy === 'new'} onClick={create}>
            New hunt
          </Button>
        </div>
      </div>

      <div className="mt-6 flex gap-1" role="tablist">
        {(['active', 'archived'] as const).map((v) => (
          <button
            key={v}
            role="tab"
            aria-selected={view === v}
            onClick={() => setView(v)}
            className={`rounded-full px-3.5 py-1.5 text-sm font-bold ${view === v ? 'bg-moss text-white' : 'text-ink-soft hover:bg-ink/5'}`}
          >
            {v === 'active' ? 'Active' : `Archived${archivedCount ? ` (${archivedCount})` : ''}`}
          </button>
        ))}
      </div>

      <div className="mt-4">
        <ErrorNote>{error}</ErrorNote>
      </div>

      {hunts === null ? (
        <div className="mt-16 flex justify-center text-moss">
          <Spinner className="size-6" />
        </div>
      ) : shown.length === 0 ? (
        <div className="mt-6 rounded-3xl border-2 border-dashed border-ink/15 px-6 py-14 text-center">
          {view === 'active' ? (
            <>
              <h2 className="font-display text-2xl font-bold">Start your first trail</h2>
              <p className="mx-auto mt-2 max-w-md text-ink-soft">
                Create a hunt from scratch, or import <code className="rounded bg-ink/5 px-1">examples/lantern-trail.json</code> to try a ready-made one.
              </p>
              <Button className="mt-6" onClick={create} busy={busy === 'new'}>
                New hunt
              </Button>
            </>
          ) : (
            <p className="text-ink-soft">Archived hunts show up here. Their past games stay in history.</p>
          )}
        </div>
      ) : (
        <ul className="mt-4 grid gap-3">
          {shown.map((h) => (
            <li key={h.id} className="flex flex-wrap items-center gap-4 rounded-2xl bg-white px-5 py-4 ring-1 ring-ink/10">
              <Link to={`/host/hunts/${h.id}`} className="min-w-0 flex-1 basis-64">
                <h2 className="truncate font-display text-xl font-bold hover:text-moss">{h.title}</h2>
                <p className="truncate text-sm text-ink-soft">
                  {h.puzzles[0]?.count ?? 0} puzzles, edited {new Date(h.updated_at).toLocaleDateString()}
                  {h.description && ` — ${h.description}`}
                </p>
              </Link>
              <div className="flex flex-wrap gap-1.5">
                {!h.archived_at && (
                  <Button size="sm" onClick={() => navigate(`/host/hunts/${h.id}/launch`)}>
                    Launch game
                  </Button>
                )}
                <Button size="sm" variant="ghost" busy={busy === `dup${h.id}`} onClick={() => run(`dup${h.id}`, async () => { await duplicateHunt(h.id); await load(); })}>
                  Duplicate
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => run(`exp${h.id}`, async () => downloadJson(`${h.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.json`, await exportHuntById(h.id)))}
                >
                  Export
                </Button>
                <Button size="sm" variant="ghost" busy={busy === h.id} onClick={() => setArchived(h, !h.archived_at)}>
                  {h.archived_at ? 'Restore' : 'Archive'}
                </Button>
                <Button size="sm" variant="ghost" className="text-[#b3261e]" onClick={() => setToDelete(h)}>
                  Delete
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Modal open={!!toDelete} onClose={() => setToDelete(null)} title="Delete this hunt?">
        <p className="text-ink-soft">
          “{toDelete?.title}” and its puzzles will be deleted. Results of games you already ran are kept in history.
        </p>
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setToDelete(null)}>
            Keep it
          </Button>
          <Button
            variant="danger"
            busy={busy === 'del'}
            onClick={() =>
              run('del', async () => {
                const { error } = await supabase.from('hunts').delete().eq('id', toDelete!.id);
                if (error) throw error;
                setToDelete(null);
                await load();
              })
            }
          >
            Delete hunt
          </Button>
        </div>
      </Modal>
    </div>
  );
}
