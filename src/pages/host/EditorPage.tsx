import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { supabase } from '../../lib/supabase';
import { loadHunt, uploadPuzzleImage } from '../../lib/hunts';
import { exportHunt, downloadJson } from '../../lib/huntIO';
import { createSession, friendlyError, getHostSession, hostIssueTeamToken } from '../../lib/api';
import { teamLinkUrl } from '../../lib/format';
import { Button, ErrorNote, Field, Input, Modal, Spinner, Textarea } from '../../components/ui';
import { RichTextEditor } from '../../components/RichTextEditor';
import { AnswersInput } from '../../components/AnswersInput';
import { scoringOf, type Hunt, type HuntSettings, type Puzzle } from '../../lib/types';

type SaveState = 'idle' | 'saving' | 'saved' | 'error';
type PuzzlePatch = Partial<Pick<Puzzle, 'title' | 'content' | 'image_url' | 'answers' | 'hint' | 'setup_notes'>>;

/** Debounced per-key autosave. Flushes pending writes on unmount. */
function useAutosave(onState: (s: SaveState) => void) {
  const timers = useRef(new Map<string, { t: number; run: () => Promise<void> }>());
  const exec = useCallback(
    async (run: () => Promise<void>) => {
      onState('saving');
      try {
        await run();
        onState('saved');
      } catch {
        onState('error');
      }
    },
    [onState],
  );
  const schedule = useCallback(
    (key: string, run: () => Promise<void>, delay = 700) => {
      const prev = timers.current.get(key);
      if (prev) window.clearTimeout(prev.t);
      onState('saving');
      const t = window.setTimeout(() => {
        timers.current.delete(key);
        void exec(run);
      }, delay);
      timers.current.set(key, { t, run });
    },
    [exec, onState],
  );
  useEffect(() => {
    const map = timers.current;
    return () => {
      map.forEach(({ t, run }) => {
        window.clearTimeout(t);
        void run();
      });
      map.clear();
    };
  }, []);
  return schedule;
}

export default function EditorPage() {
  const { huntId } = useParams();
  const navigate = useNavigate();
  const [hunt, setHunt] = useState<Hunt | null>(null);
  const [puzzles, setPuzzles] = useState<Puzzle[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [save, setSave] = useState<SaveState>('idle');
  const [previewBusy, setPreviewBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<Puzzle | null>(null);
  const schedule = useAutosave(setSave);

  useEffect(() => {
    if (!huntId) return;
    loadHunt(huntId)
      .then(({ hunt, puzzles }) => {
        setHunt(hunt);
        setPuzzles(puzzles);
        setSelected(puzzles[0]?.id ?? null);
      })
      .catch((e) => setError(e.message));
  }, [huntId]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const patchHunt = (patch: Partial<Pick<Hunt, 'title' | 'description'>>) => {
    if (!hunt) return;
    setHunt({ ...hunt, ...patch });
    schedule('hunt', async () => {
      const { error } = await supabase.from('hunts').update(patch).eq('id', hunt.id);
      if (error) throw error;
    });
  };

  const patchSettings = (patch: Partial<HuntSettings>) => {
    if (!hunt) return;
    const settings = { ...hunt.settings, ...patch };
    setHunt({ ...hunt, settings });
    schedule('settings', async () => {
      const { error } = await supabase.from('hunts').update({ settings }).eq('id', hunt.id);
      if (error) throw error;
    });
  };

  const pending = useRef(new Map<string, PuzzlePatch>());
  const patchPuzzle = (id: string, patch: PuzzlePatch) => {
    setPuzzles((ps) => ps.map((p) => (p.id === id ? { ...p, ...patch } : p)));
    pending.current.set(id, { ...pending.current.get(id), ...patch });
    schedule(`p:${id}`, async () => {
      const body = pending.current.get(id);
      pending.current.delete(id);
      if (!body) return;
      const { error } = await supabase.from('puzzles').update(body).eq('id', id);
      if (error) throw error;
    });
  };

  const addPuzzle = async () => {
    if (!hunt) return;
    const position = puzzles.reduce((m, p) => Math.max(m, p.position), -1) + 1;
    const { data, error } = await supabase
      .from('puzzles')
      .insert({ hunt_id: hunt.id, position, title: `Clue ${puzzles.length + 1}` })
      .select('*')
      .single();
    if (error) return setError(error.message);
    setPuzzles((ps) => [...ps, data as Puzzle]);
    setSelected(data.id);
  };

  const deletePuzzle = async (p: Puzzle) => {
    const { error } = await supabase.from('puzzles').delete().eq('id', p.id);
    if (error) return setError(error.message);
    setPuzzles((ps) => ps.filter((x) => x.id !== p.id));
    if (selected === p.id) setSelected(puzzles.find((x) => x.id !== p.id)?.id ?? null);
    setConfirmDelete(null);
  };

  const onDragEnd = async ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = puzzles.findIndex((p) => p.id === active.id);
    const to = puzzles.findIndex((p) => p.id === over.id);
    const next = arrayMove(puzzles, from, to).map((p, i) => ({ ...p, position: i }));
    const changed = next.filter((p, i) => puzzles.find((o) => o.id === p.id)?.position !== i);
    setPuzzles(next);
    setSave('saving');
    const results = await Promise.all(changed.map((p) => supabase.from('puzzles').update({ position: p.position }).eq('id', p.id)));
    setSave(results.some((r) => r.error) ? 'error' : 'saved');
  };

  const preview = async () => {
    if (!hunt) return;
    const win = window.open('about:blank', '_blank'); // open now so popup blockers allow it
    setPreviewBusy(true);
    setError('');
    try {
      const id = await createSession(hunt.id, {
        is_preview: true,
        ...scoringOf(hunt.settings),
        teams: [{ name: 'Playtest', color: '#ffb627', order_mode: 'forward' }],
      });
      const state = await getHostSession(id);
      const token = await hostIssueTeamToken(state.teams[0].id);
      if (win) win.location.href = teamLinkUrl(token);
      else window.location.href = teamLinkUrl(token);
    } catch (e) {
      win?.close();
      setError(friendlyError(e));
    } finally {
      setPreviewBusy(false);
    }
  };

  if (error && !hunt) return <ErrorNote>{error}</ErrorNote>;
  if (!hunt)
    return (
      <div className="mt-16 flex justify-center text-moss">
        <Spinner className="size-6" />
      </div>
    );

  const current = puzzles.find((p) => p.id === selected) ?? null;
  const missing = puzzles.filter((p) => p.answers.length === 0).length;

  return (
    <div>
      <div className="flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-1 basis-80">
          <Link to="/host" className="text-sm font-bold text-ink-soft hover:text-ink">
            ‹ All hunts
          </Link>
          <input
            value={hunt.title}
            onChange={(e) => patchHunt({ title: e.target.value.slice(0, 120) })}
            onBlur={(e) => !e.target.value.trim() && patchHunt({ title: 'Untitled hunt' })}
            aria-label="Hunt title"
            className="mt-1 w-full rounded-lg bg-transparent font-display text-4xl font-extrabold outline-none focus:bg-white/70"
          />
          <input
            value={hunt.description}
            onChange={(e) => patchHunt({ description: e.target.value.slice(0, 2000) })}
            placeholder="Short description for your own reference"
            aria-label="Hunt description"
            className="mt-1 w-full rounded-lg bg-transparent text-ink-soft outline-none placeholder:text-ink-soft/50 focus:bg-white/70"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SaveIndicator state={save} />
          <Button variant="ghost" size="sm" onClick={() => downloadJson(`${hunt.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.json`, exportHunt(hunt, puzzles))}>
            Export
          </Button>
          <Button variant="ghost" size="sm" onClick={() => navigate(`/host/hunts/${hunt.id}/print`)}>
            Print cards
          </Button>
          <Button variant="secondary" size="sm" busy={previewBusy} disabled={!puzzles.length || missing > 0} onClick={preview}>
            Playtest
          </Button>
          <Button size="sm" disabled={!puzzles.length || missing > 0} onClick={() => navigate(`/host/hunts/${hunt.id}/launch`)}>
            Launch game
          </Button>
        </div>
      </div>

      <div className="mt-3 space-y-2">
        <ErrorNote>{error}</ErrorNote>
        {missing > 0 && (
          <p className="text-sm font-medium text-[#7a5300]">
            {missing === 1 ? 'One puzzle needs' : `${missing} puzzles need`} an accepted answer before you can playtest or launch.
          </p>
        )}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[20rem_1fr]">
        <aside>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-display text-lg font-bold">Trail order</h2>
            <span className="text-sm text-ink-soft">Drag to reorder</span>
          </div>
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={puzzles.map((p) => p.id)} strategy={verticalListSortingStrategy}>
              <ol className="grid gap-1.5">
                {puzzles.map((p, i) => (
                  <SortableRow key={p.id} puzzle={p} index={i} active={p.id === selected} finale={!!hunt.settings.final_fixed && puzzles.length > 1 && i === puzzles.length - 1} onSelect={() => setSelected(p.id)} />
                ))}
              </ol>
            </SortableContext>
          </DndContext>
          <Button variant="secondary" className="mt-3 w-full border-2 border-dashed border-ink/15 ring-0" onClick={addPuzzle}>
            Add puzzle
          </Button>
          <label className="mt-4 flex items-start gap-2.5 rounded-xl px-1">
            <input
              type="checkbox"
              className="mt-0.5 size-5 shrink-0 accent-moss"
              checked={!!hunt.settings.final_fixed}
              onChange={(e) => patchSettings({ final_fixed: e.target.checked })}
            />
            <span>
              <span className="block font-bold">Last puzzle is the finale</span>
              <span className="block text-sm text-ink-soft">Every team ends here. Reverse and shuffled orders only rearrange the puzzles before it.</span>
            </span>
          </label>
          <ScoringPanel settings={hunt.settings} onChange={patchSettings} />
        </aside>

        <section>
          {current ? (
            <PuzzleForm
              key={current.id}
              puzzle={current}
              number={puzzles.indexOf(current) + 1}
              onPatch={(patch) => patchPuzzle(current.id, patch)}
              onDelete={() => setConfirmDelete(current)}
              onError={setError}
            />
          ) : (
            <div className="rounded-3xl border-2 border-dashed border-ink/15 px-6 py-16 text-center">
              <h2 className="font-display text-2xl font-bold">Add the first stop</h2>
              <p className="mt-2 text-ink-soft">Each puzzle is a clue on the phone plus a code hidden somewhere for the team to find.</p>
              <Button className="mt-6" onClick={addPuzzle}>
                Add puzzle
              </Button>
            </div>
          )}
        </section>
      </div>

      <Modal open={!!confirmDelete} onClose={() => setConfirmDelete(null)} title="Delete this puzzle?">
        <p className="text-ink-soft">“{confirmDelete?.title || 'Untitled'}” will be removed from this hunt. Games already launched are not affected.</p>
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirmDelete(null)}>
            Keep it
          </Button>
          <Button variant="danger" onClick={() => confirmDelete && deletePuzzle(confirmDelete)}>
            Delete puzzle
          </Button>
        </div>
      </Modal>
    </div>
  );
}

function SaveIndicator({ state }: { state: SaveState }) {
  const text = { idle: '', saving: 'Saving…', saved: 'All changes saved', error: 'Not saved. Check your connection.' }[state];
  return (
    <span aria-live="polite" className={`mr-2 text-sm ${state === 'error' ? 'font-bold text-[#b3261e]' : 'text-ink-soft'}`}>
      {text}
    </span>
  );
}

function SortableRow({ puzzle, index, active, finale, onSelect }: { puzzle: Puzzle; index: number; active: boolean; finale: boolean; onSelect: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: puzzle.id });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`flex items-center gap-2 rounded-xl bg-white pr-2 ring-1 transition-shadow ${
        active ? 'ring-2 ring-moss' : 'ring-ink/10'
      } ${isDragging ? 'z-10 shadow-lg' : ''}`}
    >
      <button
        {...attributes}
        {...listeners}
        aria-label={`Reorder ${puzzle.title || 'puzzle'}`}
        className="grid h-12 w-8 cursor-grab touch-none place-items-center text-ink-soft/60 hover:text-ink active:cursor-grabbing"
      >
        <svg viewBox="0 0 10 16" className="h-4 w-2.5" fill="currentColor">
          {[2, 8, 14].flatMap((y) => [<circle key={`a${y}`} cx="2" cy={y} r="1.5" />, <circle key={`b${y}`} cx="8" cy={y} r="1.5" />])}
        </svg>
      </button>
      <button onClick={onSelect} className="flex min-w-0 flex-1 items-center gap-3 py-2.5 text-left">
        <span className={`grid size-7 shrink-0 place-items-center rounded-full font-display text-sm font-bold ${active ? 'bg-moss text-white' : 'bg-chalk-deep'}`}>
          {index + 1}
        </span>
        <span className="min-w-0 flex-1 truncate font-bold">{puzzle.title || 'Untitled'}</span>
        {finale && <span className="shrink-0 rounded-full bg-lantern/25 px-2 py-0.5 text-xs font-bold text-[#7a5300]">Finale</span>}
        {puzzle.answers.length === 0 && <span className="size-2.5 shrink-0 rounded-full bg-lantern" title="Needs an answer" />}
      </button>
    </li>
  );
}

function PuzzleForm({
  puzzle,
  number,
  onPatch,
  onDelete,
  onError,
}: {
  puzzle: Puzzle;
  number: number;
  onPatch: (p: PuzzlePatch) => void;
  onDelete: () => void;
  onError: (msg: string) => void;
}) {
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const upload = async (file: File) => {
    setUploading(true);
    try {
      onPatch({ image_url: await uploadPuzzleImage(file) });
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="rounded-3xl bg-white p-5 ring-1 ring-ink/10 sm:p-7">
      <div className="flex items-center justify-between gap-3">
        <p className="font-display font-bold text-moss">Puzzle {number}</p>
        <Button variant="ghost" size="sm" className="text-[#b3261e]" onClick={onDelete}>
          Delete
        </Button>
      </div>

      <div className="mt-3 grid gap-5">
        <Field label="Title">
          <Input value={puzzle.title} maxLength={200} onChange={(e) => onPatch({ title: e.target.value })} />
        </Field>

        <div>
          <span className="mb-1.5 block text-sm font-bold">Clue shown on the phone</span>
          <RichTextEditor value={puzzle.content} onChange={(content) => onPatch({ content })} placeholder="Write the riddle or instructions…" />
        </div>

        <div>
          <span className="mb-1.5 block text-sm font-bold">Image (optional)</span>
          {puzzle.image_url ? (
            <div className="flex items-start gap-3">
              <img src={puzzle.image_url} alt="" className="max-h-40 rounded-xl ring-1 ring-ink/10" />
              <Button variant="ghost" size="sm" onClick={() => onPatch({ image_url: null })}>
                Remove image
              </Button>
            </div>
          ) : (
            <>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void upload(f);
                }}
              />
              <Button variant="secondary" size="sm" busy={uploading} onClick={() => fileRef.current?.click()}>
                Upload image
              </Button>
            </>
          )}
        </div>

        <Field label="Accepted answers" hint="Players type one of these to unlock the next clue. Capitals and extra spaces are ignored.">
          <AnswersInput value={puzzle.answers} onChange={(answers) => onPatch({ answers })} />
        </Field>

        <Field label="Hint (optional)" hint="Players can reveal it for the time penalty set under Scoring.">
          <Textarea value={puzzle.hint ?? ''} maxLength={2000} rows={2} className="min-h-0" onChange={(e) => onPatch({ hint: e.target.value || null })} />
        </Field>

        <div className="rounded-2xl bg-chalk p-4 ring-1 ring-moss/20">
          <Field label="Hiding spot and setup notes" hint="Only you see this. It's printed on your preparation sheet.">
            <Textarea
              value={puzzle.setup_notes}
              maxLength={4000}
              rows={3}
              placeholder="e.g. Tape the card under the kitchen clock"
              onChange={(e) => onPatch({ setup_notes: e.target.value })}
            />
          </Field>
        </div>
      </div>
    </div>
  );
}

function ScoringPanel({ settings, onChange }: { settings: HuntSettings; onChange: (patch: Partial<HuntSettings>) => void }) {
  const s = scoringOf(settings);
  const secs = (v: string) => Math.max(0, Math.min(3600, Math.round(Number(v)) || 0));
  return (
    <div className="mt-6 rounded-2xl bg-white p-4 ring-1 ring-ink/10">
      <h2 className="font-display text-lg font-bold">Scoring</h2>
      <p className="mt-0.5 text-sm text-ink-soft">Penalties are added to a team's trail time. Fastest final time wins.</p>
      <label className="mt-3 flex items-center gap-2.5">
        <input
          type="checkbox"
          className="size-5 accent-moss"
          checked={s.hints_enabled}
          onChange={(e) => onChange({ hints_enabled: e.target.checked })}
        />
        <span className="font-bold">Allow hints</span>
      </label>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <Field label="Seconds per hint">
          <Input
            type="number"
            min={0}
            max={3600}
            disabled={!s.hints_enabled}
            value={s.hint_penalty_seconds}
            onChange={(e) => onChange({ hint_penalty_seconds: secs(e.target.value) })}
          />
        </Field>
        <Field label="Seconds per wrong code">
          <Input
            type="number"
            min={0}
            max={3600}
            value={s.wrong_penalty_seconds}
            onChange={(e) => onChange({ wrong_penalty_seconds: secs(e.target.value) })}
          />
        </Field>
      </div>
    </div>
  );
}
