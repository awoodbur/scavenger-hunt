import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Button, ErrorNote } from '../../components/ui';
import { sanitizeHtml } from '../../lib/format';
import { supabase } from '../../lib/supabase';
import type { Hunt, Puzzle } from '../../lib/types';

type PrintData =
  | { huntId: string; error: string }
  | { huntId: string; hunt: Hunt; puzzles: Puzzle[] };

export default function PrintPage() {
  const { huntId } = useParams();
  const [result, setResult] = useState<PrintData>();
  const [includeRiddle, setIncludeRiddle] = useState(false);

  useEffect(() => {
    if (!huntId) return;
    const controller = new AbortController();
    async function load(id: string) {
      try {
        const [hunt, puzzles] = await Promise.all([
          supabase.from('hunts').select('*').eq('id', id).abortSignal(controller.signal).single(),
          supabase.from('puzzles').select('*').eq('hunt_id', id).order('position').abortSignal(controller.signal),
        ]);
        if (hunt.error) throw new Error(hunt.error.message);
        if (puzzles.error) throw new Error(puzzles.error.message);
        if (!controller.signal.aborted) setResult({ huntId: id, hunt: hunt.data, puzzles: puzzles.data });
      } catch (error) {
        if (!controller.signal.aborted) {
          setResult({ huntId: id, error: error instanceof Error ? error.message : 'Could not load the hunt.' });
        }
      }
    }
    void load(huntId);
    return () => controller.abort();
  }, [huntId]);

  const current = result?.huntId === huntId ? result : undefined;
  const data = current && 'hunt' in current ? current : undefined;
  const error = current && 'error' in current ? current.error : undefined;

  return (
    <main className="mx-auto max-w-4xl px-4 py-6 text-ink print:max-w-none print:bg-white print:p-0 print:text-black">
      <div className="no-print mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-moss/25 pb-4">
        <Link to={huntId ? `/host/hunts/${huntId}` : '/host'} className="font-bold text-moss underline underline-offset-4">
          Back to hunt
        </Link>
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={includeRiddle} onChange={(event) => setIncludeRiddle(event.target.checked)} className="size-4 accent-moss" />
            Include riddle text on cards
          </label>
          <Button type="button" variant="lantern" disabled={!data} onClick={() => window.print()}>
            Print
          </Button>
        </div>
      </div>

      {!huntId && <ErrorNote>Missing hunt ID.</ErrorNote>}
      {error !== undefined && <ErrorNote>Could not load the hunt. {error}</ErrorNote>}
      {huntId && !current && <p role="status">Loading hunt…</p>}

      {data && (
        <>
          <section className={data.puzzles.length ? 'print-break' : undefined} aria-labelledby="prep-title">
            <header className="print-avoid border-l-4 border-lantern pl-3 print:border-black">
              <h1 className="font-display text-3xl font-bold [overflow-wrap:anywhere]">{data.hunt.title}</h1>
              <h2 id="prep-title" className="font-display text-xl font-semibold text-moss print:text-black">Host preparation sheet</h2>
            </header>
            {data.puzzles.length ? (
              <ol className="mt-4 divide-y divide-moss/25 print:divide-black/30">
                {data.puzzles.map((puzzle, index) => (
                  <li key={puzzle.id} className="print-avoid flex items-start gap-3 py-3 [overflow-wrap:anywhere]">
                    <input type="checkbox" className="mt-1 size-4 shrink-0 appearance-none rounded-xs border border-current accent-moss checked:bg-moss print:checked:bg-black" aria-label={`Puzzle ${index + 1} hidden`} />
                    <div className="min-w-0">
                      <h3 className="font-display text-lg font-bold">{index + 1}. {puzzle.title}</h3>
                      <p className="mt-1 whitespace-pre-wrap font-bold">{puzzle.setup_notes || 'No hiding location or setup notes recorded.'}</p>
                      <p className="mt-1 text-sm"><strong>Accepted codes</strong> {puzzle.answers.join(', ')}</p>
                      <p className="text-sm whitespace-pre-wrap"><strong>Hint</strong> {puzzle.hint || 'None'}</p>
                    </div>
                  </li>
                ))}
              </ol>
            ) : <p className="mt-4">This hunt has no puzzles yet.</p>}
          </section>

          {data.puzzles.length > 0 && (
            <section className="mt-8 print:mt-0" aria-labelledby="cards-title">
              <h2 id="cards-title" className="no-print mb-3 font-display text-xl font-semibold text-moss">Clue cards</h2>
              {Array.from({ length: Math.ceil(data.puzzles.length / 2) }, (_, row) => {
                const cards = data.puzzles.slice(row * 2, row * 2 + 2);
                return (
                  <div key={cards[0].id} className="print-avoid mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2 print:grid-cols-2">
                    {cards.map((puzzle) => (
                      <article key={puzzle.id} className="print-avoid min-w-0 border-2 border-dashed border-moss/60 bg-white p-4 [overflow-wrap:anywhere] print:border-black print:p-3">
                        <p className="text-sm font-semibold text-moss print:text-black">{data.hunt.title}</p>
                        <h3 className="font-display text-xl font-bold">{puzzle.title}</h3>
                        <div className="my-3 border-l-4 border-lantern pl-3 print:border-black">
                          <p className="text-sm">Code to enter</p>
                          <p className="font-display text-3xl leading-tight font-bold text-night print:text-black">{puzzle.answers[0]}</p>
                          {puzzle.answers.length > 1 && <p className="mt-1 text-sm">Also accepted: {puzzle.answers.slice(1).join(', ')}</p>}
                        </div>
                        {includeRiddle && puzzle.content && <div className="prose-clue text-sm" dangerouslySetInnerHTML={{ __html: sanitizeHtml(puzzle.content) }} />}
                        {puzzle.image_url && <img src={puzzle.image_url} alt="" className="mt-3 max-h-40 max-w-full object-contain" />}
                      </article>
                    ))}
                  </div>
                );
              })}
            </section>
          )}
        </>
      )}
    </main>
  );
}
