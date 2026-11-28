// Local stand-in for Supabase's PostgREST RPC endpoint, backed by PGlite running the real migrations.
// Lets the player UI be exercised in a browser without a Supabase project.
//   node tests/e2e/mock-supabase.ts   (then run vite with VITE_SUPABASE_URL=http://localhost:54399)
// Only anonymous RPCs are served; /mock/* endpoints perform host actions for test setup.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { anon, asRole, createDb, createUser, host, rpc } from '../db/harness.ts';

const PORT = Number(process.env.MOCK_PORT ?? 54399);
const db = await createDb();
const owner = await createUser(db, 'host@example.com');
const example = JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'examples', 'lantern-trail.json'), 'utf8'));

async function seed(teams = 2) {
  const { rows } = await db.query<{ id: string }>(
    `insert into public.hunts (owner_id, title, description, settings) values ($1, $2, $3, $4) returning id`,
    [owner, example.hunt.title, example.hunt.description, example.hunt.settings],
  );
  const huntId = rows[0].id;
  for (const [i, p] of example.puzzles.entries()) {
    await db.query(
      `insert into public.puzzles (hunt_id, position, title, content, answers, hint, setup_notes) values ($1,$2,$3,$4,$5,$6,$7)`,
      [huntId, i, p.title, p.content, p.answers, p.hint, p.setup_notes],
    );
  }
  const sessionId = await rpc<string>(db, host(owner), 'create_session', [
    huntId,
    {
      hints_enabled: true,
      hint_penalty_seconds: 60,
      wrong_penalty_seconds: 10,
      teams: [
        { name: 'Red Foxes', color: '#e4572e', order_mode: 'forward' },
        { name: 'Blue Owls', color: '#2e86ab', order_mode: 'reverse' },
        { name: 'Green Frogs', color: '#3bb273', order_mode: 'random' },
      ].slice(0, teams),
    },
  ]);
  const { rows: s } = await db.query<{ join_code: string }>(`select join_code from public.sessions where id = $1`, [sessionId]);
  return { huntId, sessionId, joinCode: s[0].join_code };
}

let current = await seed();
console.log(`mock supabase on :${PORT} session=${current.sessionId} code=${current.joinCode}`);

const ANON_RPCS = new Set(['lookup_session', 'claim_team', 'get_player_state', 'submit_answer', 'reveal_hint']);

createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  if (req.method === 'OPTIONS') return res.end();
  const body = await new Promise<string>((r) => {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => r(b));
  });
  const send = (status: number, data: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(data));
  };
  try {
    const url = new URL(req.url ?? '/', 'http://x');
    const m = url.pathname.match(/^\/rest\/v1\/rpc\/([a-z_]+)$/);
    if (m && ANON_RPCS.has(m[1])) {
      const args = JSON.parse(body || '{}') as Record<string, unknown>;
      const keys = Object.keys(args);
      const sql = `select public.${m[1]}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`;
      const result = await asRole(db, anon, async () => (await db.query<{ r: unknown }>(sql, keys.map((k) => args[k]))).rows[0].r);
      return send(200, result);
    }
    if (url.pathname === '/mock/state') return send(200, current);
    if (url.pathname === '/mock/start') {
      await rpc(db, host(owner), 'start_session', [current.sessionId]);
      return send(200, { ok: true });
    }
    if (url.pathname === '/mock/reseed') {
      current = await seed(Number(url.searchParams.get('teams') ?? 2));
      return send(200, current);
    }
    if (url.pathname === '/mock/host') return send(200, await rpc(db, host(owner), 'get_host_session', [current.sessionId]));
    send(404, { message: 'not found' });
  } catch (e) {
    send(400, { message: e instanceof Error ? e.message : String(e), code: 'P0001' });
  }
}).listen(PORT);
