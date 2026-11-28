import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { setToken } from '../../lib/playerToken';

/** Host-issued device link: /t#<token>. The token lives in the fragment so it never reaches a server log. */
export default function TeamLinkPage() {
  const navigate = useNavigate();
  useEffect(() => {
    const token = window.location.hash.slice(1);
    if (/^[0-9a-f]{64}$/.test(token)) setToken(token);
    window.history.replaceState(null, '', '/t');
    navigate('/play', { replace: true });
  }, [navigate]);
  return null;
}
