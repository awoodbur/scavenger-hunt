import { Link, useNavigate } from 'react-router-dom';
import { CodeEntry } from '../components/CodeEntry';
import { Trail } from '../components/Trail';
import { getToken } from '../lib/playerToken';

export default function HomePage() {
  const navigate = useNavigate();
  const hasGame = Boolean(getToken());
  return (
    <main className="night-world flex flex-col px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-10">
      <header className="mx-auto flex w-full max-w-md items-center justify-between">
        <span className="flex items-center gap-2 font-display text-lg font-bold">
          <img src="/lantern.svg" alt="" className="size-8" /> Lantern Trail
        </span>
        <Link to="/host" className="rounded-full px-3 py-2 text-sm font-bold text-white/70 hover:bg-white/10 hover:text-white">
          Host a hunt
        </Link>
      </header>

      <section className="mx-auto mt-14 w-full max-w-md flex-1">
        <h1 className="font-display text-[clamp(2.6rem,11vw,3.6rem)] leading-[0.95] font-extrabold tracking-tight">
          The next clue is out there.
        </h1>
        <p className="mt-4 max-w-sm text-lg text-white/75">One phone per team. Solve a clue, find the code, unlock the next stop.</p>
        <div className="my-9 opacity-90">
          <Trail total={6} solved={2} />
        </div>

        {hasGame && (
          <Link
            to="/play"
            className="mb-6 flex items-center justify-between rounded-2xl bg-moss/80 px-5 py-4 font-bold ring-1 ring-moss-light/50 hover:bg-moss"
          >
            Continue your hunt
            <span aria-hidden className="text-2xl text-lantern">›</span>
          </Link>
        )}
        <CodeEntry onSubmit={(code) => navigate(`/join/${code}`)} />
      </section>
    </main>
  );
}
