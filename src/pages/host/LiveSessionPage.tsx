import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import {
  cancelSession,
  endSession,
  friendlyError,
  getHostSession,
  hostAdvanceTeam,
  hostIssueTeamToken,
  startSession,
} from '../../lib/api';
import { serverOffsetMs, useSessionSignal } from '../../lib/realtime';
import { formatDuration, joinUrl, teamLinkUrl } from '../../lib/format';
import { Button, ErrorNote, Modal, Spinner, StatusBadge } from '../../components/ui';
import { Trail } from '../../components/Trail';
import type { HostSessionState, HostTeam } from '../../lib/types';

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [active]);
  return now;
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      variant="secondary"
      size="sm"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        window.setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? 'Copied' : label}
    </Button>
  );
}

export default function LiveSessionPage() {
  const { sessionId } = useParams();
  const [data, setData] = useState<HostSessionState | null>(null);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<null | { title: string; body: string; action: string; run: () => Promise<unknown> }>(null);
  const [link, setLink] = useState<{ team: HostTeam; url: string } | null>(null);

  const load = useCallback(async () => {
    if (!sessionId) return;
    try {
      const d = await getHostSession(sessionId);
      setData(d);
      setOffset(serverOffsetMs(d.session.server_now));
    } catch (e) {
      setError(friendlyError(e));
    }
  }, [sessionId]);

  useEffect(() => {
    const t = window.setTimeout(load, 0);
    return () => window.clearTimeout(t);
  }, [load]);
  const running = data?.session.status === 'active' || data?.session.status === 'lobby';
  useSessionSignal(running ? sessionId : null, load, 10000);
  const now = useNow(data?.session.status === 'active');

  const act = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    setError('');
    try {
      await fn();
      await load();
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(null);
      setConfirm(null);
    }
  };

  if (!data)
    return error ? (
      <ErrorNote>{error}</ErrorNote>
    ) : (
      <div className="mt-16 flex justify-center text-moss">
        <Spinner className="size-6" />
      </div>
    );

  const { session, teams, puzzles, attempts, standings } = data;
  const startedAt = session.started_at ? Date.parse(session.started_at) : null;
  const end = session.ended_at ? Date.parse(session.ended_at) : now + offset;
  const elapsedFor = (t: HostTeam) =>
    startedAt == null ? 0 : ((t.finished_at ? Date.parse(t.finished_at) : end) - startedAt) / 1000;
  const claimedCount = teams.filter((t) => t.claimed).length;
  const url = joinUrl(session.join_code);
  const teamName = (id: string) => teams.find((t) => t.id === id);
  const showStandings = session.status === 'finished' || teams.some((t) => t.finished_at);

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link to="/host/sessions" className="text-sm font-bold text-ink-soft hover:text-ink">
            ‹ All games
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <h1 className="font-display text-4xl font-extrabold">{session.title}</h1>
            <StatusBadge status={session.status} />
            {session.is_preview && <span className="rounded-full bg-ink/5 px-2.5 py-0.5 text-sm font-bold text-ink-soft">Playtest</span>}
          </div>
          <p className="mt-1 text-ink-soft">
            {session.status === 'lobby'
              ? `${claimedCount} of ${teams.length} teams have joined.`
              : startedAt
                ? `Started ${new Date(startedAt).toLocaleString()} · ${formatDuration((end - startedAt) / 1000)} elapsed`
                : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {session.status === 'lobby' && (
            <Button
              size="lg"
              busy={busy === 'start'}
              onClick={() =>
                claimedCount < teams.length
                  ? setConfirm({
                      title: 'Start without every team?',
                      body: `${teams.length - claimedCount} team(s) haven't joined yet. They can still join after the start, but their clock starts now.`,
                      action: 'Start game',
                      run: () => startSession(session.id),
                    })
                  : act('start', () => startSession(session.id))
              }
            >
              Start game
            </Button>
          )}
          {session.status === 'active' && (
            <Button
              variant="secondary"
              onClick={() =>
                setConfirm({
                  title: 'End the game now?',
                  body: 'Teams still on the trail are ranked by how many stops they found. Results are saved.',
                  action: 'End game',
                  run: () => endSession(session.id),
                })
              }
            >
              End game
            </Button>
          )}
          {(session.status === 'lobby' || session.status === 'active') && (
            <Button
              variant="danger"
              onClick={() =>
                setConfirm({
                  title: 'Cancel this game?',
                  body: 'Players will see that the game was cancelled. No winner is declared.',
                  action: 'Cancel game',
                  run: () => cancelSession(session.id),
                })
              }
            >
              Cancel game
            </Button>
          )}
        </div>
      </div>

      <div className="mt-4">
        <ErrorNote>{error}</ErrorNote>
      </div>

      {(session.status === 'lobby' || session.status === 'active') && !session.is_preview && (
        <section className="mt-6 flex flex-wrap items-center gap-6 rounded-3xl bg-night p-6 text-white">
          <div className="rounded-2xl bg-white p-3">
            <QRCodeSVG value={url} size={148} fgColor="#10233a" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-white/70">Scan the code, or go to {window.location.host}/join and enter</p>
            <p className="font-display text-6xl font-extrabold tracking-[0.18em] text-lantern">{session.join_code}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <CopyButton text={url} label="Copy join link" />
            </div>
          </div>
        </section>
      )}

      <div className="mt-8 grid gap-8 xl:grid-cols-[1fr_22rem]">
        <section>
          <h2 className="font-display text-2xl font-bold">Teams</h2>
          <ul className="mt-3 grid gap-3 md:grid-cols-2">
            {teams.map((t) => {
              const puzzleIdx = t.puzzle_order[t.current_step];
              const current = t.finished_at ? null : puzzles[puzzleIdx];
              return (
                <li key={t.id} className="rounded-2xl bg-white p-4 ring-1 ring-ink/10">
                  <div className="flex items-center gap-2.5">
                    <span className="size-4 rounded-full" style={{ background: t.color }} />
                    <h3 className="min-w-0 flex-1 truncate font-display text-lg font-bold">{t.name}</h3>
                    {!t.claimed && <span className="rounded-full bg-lantern-soft px-2 py-0.5 text-xs font-bold text-[#7a5300]">No phone yet</span>}
                    {t.finished_at && <span className="rounded-full bg-[#d4efe3] px-2 py-0.5 text-xs font-bold text-moss">Finished</span>}
                  </div>
                  <div className="mt-3">
                    <Trail total={session.puzzle_count} solved={t.current_step} color={t.color} size="sm" tone="chalk" />
                  </div>
                  <dl className="mt-3 grid grid-cols-4 gap-2 text-center">
                    <TeamStat label="Stops" value={`${t.current_step}/${session.puzzle_count}`} />
                    <TeamStat label="Time" value={formatDuration(elapsedFor(t))} />
                    <TeamStat label="Wrong" value={String(t.wrong_attempts)} />
                    <TeamStat label="Hints" value={String(t.hints_used)} />
                  </dl>
                  {t.penalty_seconds > 0 && <p className="mt-2 text-sm text-ink-soft">Penalty so far: +{formatDuration(t.penalty_seconds)}</p>}
                  {current && session.status !== 'finished' && session.status !== 'cancelled' && (
                    <div className="mt-3 rounded-xl bg-chalk px-3 py-2 text-sm">
                      <p>
                        <span className="text-ink-soft">On: </span>
                        <span className="font-bold">{current.title || `Puzzle ${puzzleIdx + 1}`}</span>
                      </p>
                      {current.setup_notes && <p className="mt-0.5 text-ink-soft">{current.setup_notes}</p>}
                    </div>
                  )}
                  {(session.status === 'lobby' || session.status === 'active') && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        busy={busy === `link${t.id}`}
                        onClick={() => {
                          const go = () =>
                            act(`link${t.id}`, async () => {
                              const token = await hostIssueTeamToken(t.id);
                              setLink({ team: t, url: teamLinkUrl(token) });
                            });
                          if (t.claimed)
                            setConfirm({
                              title: `Move ${t.name} to a new phone?`,
                              body: 'The phone they use now will be signed out of the game. Progress is kept.',
                              action: 'Create new link',
                              run: async () => {
                                const token = await hostIssueTeamToken(t.id);
                                setLink({ team: t, url: teamLinkUrl(token) });
                              },
                            });
                          else void go();
                        }}
                      >
                        {t.claimed ? 'Move to new phone' : 'Link a phone'}
                      </Button>
                      {session.status === 'active' && !t.finished_at && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setConfirm({
                              title: `Skip ${t.name} past this stop?`,
                              body: `They'll move on from “${current?.title ?? 'this puzzle'}” without a code. No penalty is added.`,
                              action: 'Advance team',
                              run: () => hostAdvanceTeam(t.id, t.current_step),
                            })
                          }
                        >
                          Advance one stop
                        </Button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        <aside className="grid content-start gap-8">
          {showStandings && (
            <section>
              <h2 className="font-display text-2xl font-bold">{session.status === 'finished' ? 'Final standings' : 'Standings'}</h2>
              <ol className="mt-3 grid gap-1.5">
                {standings.map((s) => (
                  <li
                    key={s.team_id}
                    className={`flex items-center gap-3 rounded-xl px-3 py-2.5 ${s.rank === 1 && s.finished ? 'bg-lantern-soft ring-1 ring-lantern' : 'bg-white ring-1 ring-ink/10'}`}
                  >
                    <span className="w-5 font-display text-lg font-bold text-ink-soft">{s.rank}</span>
                    <span className="size-3 rounded-full" style={{ background: s.color }} />
                    <span className="min-w-0 flex-1 truncate font-bold">{s.name}</span>
                    <span className="text-right text-sm tabular-nums">
                      {s.finished ? (
                        <>
                          <span className="block font-display text-base font-bold">{formatDuration(s.total_seconds)}</span>
                          <span className="text-ink-soft">
                            {formatDuration(s.raw_seconds)} + {formatDuration(s.penalty_seconds)}
                          </span>
                        </>
                      ) : (
                        <span className="text-ink-soft">
                          {s.solved}/{session.puzzle_count} stops
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          )}

          <section>
            <h2 className="font-display text-2xl font-bold">Recent guesses</h2>
            {attempts.length === 0 ? (
              <p className="mt-2 text-ink-soft">Guesses show up here as teams enter codes.</p>
            ) : (
              <ul className="mt-3 grid gap-1">
                {attempts.map((a, i) => {
                  const team = teamName(a.team_id);
                  return (
                    <li key={i} className="flex items-center gap-2 text-sm">
                      <span className="size-2.5 shrink-0 rounded-full" style={{ background: team?.color }} />
                      <span className="truncate font-bold">{team?.name}</span>
                      <span className={`min-w-0 flex-1 truncate ${a.correct ? 'text-moss' : 'text-ink-soft line-through'}`}>{a.answer}</span>
                      <span className="shrink-0 text-ink-soft tabular-nums">{new Date(a.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </aside>
      </div>

      <Modal open={!!confirm} onClose={() => setConfirm(null)} title={confirm?.title ?? ''}>
        <p className="text-ink-soft">{confirm?.body}</p>
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirm(null)}>
            Go back
          </Button>
          <Button busy={busy === 'confirm'} onClick={() => confirm && act('confirm', confirm.run)}>
            {confirm?.action}
          </Button>
        </div>
      </Modal>

      <Modal open={!!link} onClose={() => setLink(null)} title={`Phone link for ${link?.team.name ?? ''}`}>
        {link && (
          <div className="text-center">
            <p className="text-ink-soft">Scan this with the team's phone. It opens the game straight into their trail. Anyone with this link plays as this team, so only share it with them.</p>
            <div className="mt-4 inline-block rounded-2xl bg-white p-3 ring-1 ring-ink/10">
              <QRCodeSVG value={link.url} size={200} fgColor="#10233a" />
            </div>
            <div className="mt-4 flex justify-center gap-2">
              <CopyButton text={link.url} label="Copy link" />
              {session.is_preview && (
                <Button size="sm" onClick={() => window.open(link.url, '_blank')}>
                  Open here
                </Button>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

function TeamStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-chalk/70 py-1.5">
      <dt className="text-xs text-ink-soft">{label}</dt>
      <dd className="font-display font-bold tabular-nums">{value}</dd>
    </div>
  );
}
