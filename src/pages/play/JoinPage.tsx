import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { claimTeam, friendlyError, lookupSession } from '../../lib/api';
import { setToken } from '../../lib/playerToken';
import type { LobbyInfo } from '../../lib/types';
import { CodeEntry } from '../../components/CodeEntry';
import { Spinner } from '../../components/ui';

export default function JoinPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const [lobby, setLobby] = useState<LobbyInfo | null | undefined>(undefined);
  const [error, setError] = useState('');
  const [claiming, setClaiming] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!code) return;
    try {
      setLobby(await lookupSession(code));
    } catch (e) {
      setError(friendlyError(e));
    }
  }, [code]);

  useEffect(() => {
    if (!code) return;
    const first = window.setTimeout(load, 0);
    const t = window.setInterval(load, 5000); // keep "already has a phone" fresh while choosing
    return () => {
      window.clearTimeout(first);
      window.clearInterval(t);
    };
  }, [code, load]);

  const claim = async (teamId: string) => {
    if (!code) return;
    setClaiming(teamId);
    setError('');
    try {
      setToken(await claimTeam(code, teamId));
      navigate('/play', { replace: true });
    } catch (e) {
      setError(friendlyError(e));
      void load();
    } finally {
      setClaiming(null);
    }
  };

  return (
    <main className="night-world px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-10">
      <div className="mx-auto max-w-md">
        <Link to="/" className="inline-flex items-center gap-2 font-display font-bold text-white/80">
          <img src="/lantern.svg" alt="" className="size-7" /> Lantern Trail
        </Link>

        {!code && (
          <div className="mt-12">
            <h1 className="mb-6 font-display text-4xl font-extrabold">Join a hunt</h1>
            <CodeEntry onSubmit={(c) => navigate(`/join/${c}`)} />
          </div>
        )}

        {code && lobby === undefined && !error && (
          <div className="mt-24 flex justify-center text-lantern">
            <Spinner className="size-8" />
          </div>
        )}

        {code && lobby === null && (
          <div className="mt-12">
            <h1 className="font-display text-3xl font-bold">No open hunt uses code {code}</h1>
            <p className="mt-2 text-white/75">Check the code with your host. Finished games can no longer be joined.</p>
            <div className="mt-8">
              <CodeEntry key={code} onSubmit={(c) => navigate(`/join/${c}`)} />
            </div>
          </div>
        )}

        {lobby && (
          <div className="mt-10">
            <p className="text-white/70">
              {lobby.puzzle_count} stops, code {code}
            </p>
            <h1 className="font-display text-4xl leading-tight font-extrabold">{lobby.title}</h1>
            <h2 className="mt-8 mb-3 text-lg font-bold">Which team is holding this phone?</h2>
            {error && <p role="alert" className="mb-3 rounded-xl bg-coral/15 px-4 py-3 text-coral">{error}</p>}
            <ul className="grid gap-3">
              {lobby.teams.map((t) => (
                <li key={t.id}>
                  <button
                    disabled={t.claimed || claiming !== null}
                    onClick={() => claim(t.id)}
                    className="flex min-h-18 w-full items-center gap-4 rounded-2xl bg-night-soft px-5 py-4 text-left ring-1 ring-white/10 transition hover:ring-lantern/70 active:scale-[0.99] disabled:opacity-45"
                  >
                    <span className="size-9 shrink-0 rounded-full ring-4 ring-white/10" style={{ background: t.color }} />
                    <span className="flex-1">
                      <span className="block font-display text-xl font-bold">{t.name}</span>
                      <span className="text-sm text-white/60">{t.claimed ? 'Already has a phone' : 'Tap to play as this team'}</span>
                    </span>
                    {claiming === t.id && <Spinner className="text-lantern" />}
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-6 text-sm text-white/55">Each team plays on one phone. If a phone breaks, your host can link a new one.</p>
          </div>
        )}
        {error && !lobby && <p role="alert" className="mt-6 text-coral">{error}</p>}
      </div>
    </main>
  );
}
