import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { Button, ErrorNote, Field, Input } from '../../components/ui';

export default function LoginPage() {
  const { session } = useAuth();
  const location = useLocation();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  if (session) return <Navigate to={(location.state as { from?: string } | null)?.from ?? '/host'} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    const { data, error } =
      mode === 'signin'
        ? await supabase.auth.signInWithPassword({ email, password })
        : await supabase.auth.signUp({ email, password, options: { emailRedirectTo: `${window.location.origin}/host` } });
    setBusy(false);
    if (error) setError(error.message);
    else if (mode === 'signup' && !data.session) setNotice('Check your inbox to confirm your email, then sign in.');
  };

  return (
    <main className="chalk-world grid place-items-center px-5 py-10">
      <div className="w-full max-w-sm">
        <Link to="/" className="mb-8 inline-flex items-center gap-2 font-display text-lg font-bold">
          <img src="/lantern.svg" alt="" className="size-8" /> Lantern Trail
        </Link>
        <h1 className="font-display text-4xl font-extrabold">{mode === 'signin' ? 'Sign in to host' : 'Create a host account'}</h1>
        <p className="mt-2 text-ink-soft">Players never need an account. Only hosts who build and run hunts do.</p>
        <form onSubmit={submit} className="mt-8 grid gap-4">
          <Field label="Email">
            <Input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Password" hint={mode === 'signup' ? 'At least 8 characters.' : undefined}>
            <Input
              type="password"
              required
              minLength={mode === 'signup' ? 8 : undefined}
              autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <ErrorNote>{error}</ErrorNote>
          {notice && <p className="rounded-xl bg-[#d4efe3] px-3.5 py-2.5 text-sm font-medium text-moss">{notice}</p>}
          <Button size="lg" busy={busy}>
            {mode === 'signin' ? 'Sign in' : 'Create account'}
          </Button>
        </form>
        <button className="mt-5 text-sm font-bold text-moss hover:underline" onClick={() => setMode(mode === 'signin' ? 'signup' : 'signin')}>
          {mode === 'signin' ? 'New here? Create a host account' : 'Already have an account? Sign in'}
        </button>
      </div>
    </main>
  );
}
