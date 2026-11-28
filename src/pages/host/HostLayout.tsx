import { Link, NavLink, Outlet } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';

const tab = ({ isActive }: { isActive: boolean }) =>
  `rounded-full px-3.5 py-2 text-sm font-bold transition ${isActive ? 'bg-ink text-white' : 'text-ink-soft hover:bg-ink/5 hover:text-ink'}`;

export default function HostLayout() {
  const { session } = useAuth();
  return (
    <div className="chalk-world">
      <header className="no-print sticky top-0 z-20 border-b border-ink/10 bg-chalk/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4 sm:px-6">
          <Link to="/host" className="mr-2 flex items-center gap-2 font-display text-lg font-bold">
            <img src="/lantern.svg" alt="" className="size-8" />
            <span className="hidden sm:inline">Lantern Trail</span>
          </Link>
          <nav className="flex gap-1">
            <NavLink to="/host" end className={tab}>
              Hunts
            </NavLink>
            <NavLink to="/host/sessions" className={tab}>
              Games
            </NavLink>
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <span className="hidden max-w-48 truncate text-sm text-ink-soft md:inline">{session?.user.email}</span>
            <button onClick={() => supabase.auth.signOut()} className="rounded-full px-3 py-2 text-sm font-bold text-ink-soft hover:bg-ink/5">
              Sign out
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <Outlet />
      </main>
    </div>
  );
}
