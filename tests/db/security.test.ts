import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { HostSessionState } from '../../src/lib/types';
import { anon, asRole, createDb, createUser, host, rpc, type Db } from './harness';
import {
  claim, createSession, exampleConfig, getHostSession, insertHunt, lanternTrail, lookup, playerState, reveal, submit,
} from './fixtures';

function expectNoSecrets(value: unknown, forbiddenKeys: readonly string[], secretStrings: readonly string[]) {
  if (typeof value === 'string') {
    for (const secret of secretStrings) {
      expect(value.toLowerCase()).not.toContain(secret.toLowerCase());
    }
  } else if (Array.isArray(value)) {
    for (const item of value) expectNoSecrets(item, forbiddenKeys, secretStrings);
  } else if (value !== null && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      expect(forbiddenKeys).not.toContain(key);
      expectNoSecrets(key, [], secretStrings);
      expectNoSecrets(child, forbiddenKeys, secretStrings);
    }
  }
}

describe('database security', () => {
  let db: Db;
  let owner: ReturnType<typeof host>;
  let otherHost: ReturnType<typeof host>;
  let huntId: string;
  let session: HostSessionState['session'];
  let teams: HostSessionState['teams'];
  let tokenA: string;
  let tokenB: string;
  let tokenHashes: string[];

  const publicTables = [
    'hunts', 'puzzles', 'sessions', 'session_puzzles', 'teams', 'team_steps', 'attempts',
  ];

  beforeAll(async () => {
    db = await createDb();
    owner = host(await createUser(db, 'owner@example.test'));
    otherHost = host(await createUser(db, 'other-host@example.test'));
    ({ huntId } = await insertHunt(db, owner));
    const sessionId = await createSession(db, owner, huntId);
    ({ session, teams } = await getHostSession(db, owner, sessionId));
    tokenA = await claim(db, session.join_code, teams[0].id);
    tokenB = await claim(db, session.join_code, teams[1].id);
    await rpc(db, owner, 'start_session', [session.id]);
    await reveal(db, tokenA, 0);
    await submit(db, tokenA, 0, 'seed wrong answer');
    const { rows } = await db.query<{ token_hash: string }>(
      'select token_hash from public.teams where session_id = $1 order by slot', [session.id],
    );
    tokenHashes = rows.map((row) => row.token_hash);
  });

  afterAll(async () => { await db?.close(); });

  it.each(publicTables)('denies anonymous SELECT on public.%s', async (table) => {
    // Request a granted column on teams so this probes the role as well as column privileges.
    const columns = table === 'teams' ? 'id' : '*';
    await expect(asRole(db, anon, () => db.query(`select ${columns} from public.${table}`)))
      .rejects.toMatchObject({ code: '42501', message: expect.stringContaining('permission denied') });
  });

  const hostCalls: { fn: string; args: () => unknown[]; ownershipError: string }[] = [
    { fn: 'create_session', args: () => [huntId, exampleConfig], ownershipError: 'hunt_not_found' },
    { fn: 'get_host_session', args: () => [session.id], ownershipError: 'session_not_found' },
    { fn: 'start_session', args: () => [session.id], ownershipError: 'session_not_found' },
    { fn: 'cancel_session', args: () => [session.id], ownershipError: 'session_not_found' },
    { fn: 'end_session', args: () => [session.id], ownershipError: 'session_not_found' },
    { fn: 'host_advance_team', args: () => [teams[0].id, 0], ownershipError: 'team_not_found' },
    { fn: 'host_issue_team_token', args: () => [teams[0].id], ownershipError: 'team_not_found' },
  ];

  it.each(hostCalls)('denies anonymous execution of $fn', async ({ fn, args }) => {
    await expect(rpc(db, anon, fn, args())).rejects.toMatchObject({
      code: '42501', message: expect.stringContaining('permission denied for function'),
    });
  });

  it.each(hostCalls)('hides host A data from host B when calling $fn', async ({ fn, args, ownershipError }) => {
    await expect(rpc(db, otherHost, fn, args())).rejects.toMatchObject({
      code: 'P0002', message: ownershipError,
    });
  });

  it.each(publicTables)('enforces host ownership through RLS on public.%s', async (table) => {
    const select = () => db.query(`select ${table === 'teams' ? 'id' : '*'} from public.${table}`);
    expect((await asRole(db, owner, select)).rows.length).toBeGreaterThan(0);
    expect((await asRole(db, otherHost, select)).rows).toEqual([]);
  });

  it('denies token_hash SELECT even to the session owner', async () => {
    await expect(asRole(db, owner, () => db.query(
      'select token_hash from public.teams where id = $1', [teams[0].id],
    ))).rejects.toMatchObject({ code: '42501' });
  });

  it('scopes tokens to their own team and excludes secrets from state and submit payloads', async () => {
    const privateKeys = ['answers', 'setup_notes', 'token_hash'];
    for (const [token, team, firstPuzzle, nextPuzzle] of [
      [tokenA, teams[0], 0, 1],
      [tokenB, teams[1], 4, 3],
    ] as const) {
      const state = await playerState(db, token);
      expect(state.team.id).toBe(team.id);
      expect(state.teams.filter((entry) => entry.is_me).map((entry) => entry.id)).toEqual([team.id]);
      expect(state.puzzle?.title).toBe(lanternTrail.puzzles[firstPuzzle].title);

      function checkSecrets(payload: unknown, visibleIndex: number) {
        const hiddenPuzzles = lanternTrail.puzzles.filter((_, index) => index !== visibleIndex);
        expectNoSecrets(payload, privateKeys, [
          tokenA, tokenB, ...tokenHashes,
          ...lanternTrail.puzzles.flatMap((puzzle) => [...puzzle.answers, puzzle.setup_notes]),
          ...hiddenPuzzles.flatMap((puzzle) => [puzzle.title, puzzle.content, puzzle.hint!]),
        ]);
      }

      checkSecrets(state, firstPuzzle);
      const wrong = await submit(db, token, 0, 'security wrong answer');
      expect(wrong.result).toBe('incorrect');
      checkSecrets(wrong, firstPuzzle);

      // Use a separate session for successful submissions so the RLS fixture stays at step zero.
      const isolatedId = await createSession(db, owner, huntId);
      const isolated = await getHostSession(db, owner, isolatedId);
      const isolatedTeamId = isolated.teams[team.slot].id;
      const isolatedToken = await claim(db, isolated.session.join_code, isolatedTeamId);
      const { rows: [credential] } = await db.query<{ token_hash: string }>(
        'select token_hash from public.teams where id = $1', [isolatedTeamId],
      );
      await rpc(db, owner, 'start_session', [isolatedId]);
      const correct = await submit(db, isolatedToken, 0, lanternTrail.puzzles[firstPuzzle].answers[0]);
      expect(correct).toMatchObject({
        result: 'correct', state: { puzzle: { title: lanternTrail.puzzles[nextPuzzle].title } },
      });
      checkSecrets(correct, nextPuzzle);
      expectNoSecrets(correct, privateKeys, [isolatedToken, credential.token_hash]);
    }
  });

  it('refuses to claim an already-claimed team and preserves its original credential', async () => {
    await expect(claim(db, session.join_code, teams[0].id)).rejects.toMatchObject({
      code: '22023', message: 'team_unavailable',
    });
    expect((await playerState(db, tokenA)).team.id).toBe(teams[0].id);
  });

  it('hides preview sessions and returns only lobby fields for a joinable session', async () => {
    const previewId = await createSession(db, owner, huntId, { ...exampleConfig, is_preview: true });
    const preview = await getHostSession(db, owner, previewId);
    expect(await lookup(db, preview.session.join_code)).toBeNull();
    await expect(claim(db, preview.session.join_code, preview.teams[0].id)).rejects.toMatchObject({
      code: '22023', message: 'team_unavailable',
    });

    const lobby = await lookup(db, session.join_code);
    expect(lobby).toEqual({
      title: session.title, status: 'active', puzzle_count: 5,
      teams: teams.map(({ id, name, color }) => ({ id, name, color, claimed: true })),
    });
    expectNoSecrets(lobby, ['session_id', 'token', 'token_hash'], [session.id, tokenA, tokenB, ...tokenHashes]);
  });

  it.each([
    { kind: 'malformed', token: 'not-a-token' },
    { kind: 'unknown', token: '0'.repeat(64) },
  ])('rejects a $kind token in each player RPC', async ({ token }) => {
    const invalid = { code: '28000', message: 'invalid_token' };
    await expect(playerState(db, token)).rejects.toMatchObject(invalid);
    await expect(submit(db, token, 0, 'guessed answer')).rejects.toMatchObject(invalid);
    await expect(reveal(db, token, 0)).rejects.toMatchObject(invalid);
  });

  it('emits only the session id in realtime payloads', async () => {
    const sessionId = await createSession(db, owner, huntId);
    const { session: newSession, teams: [team] } = await getHostSession(db, owner, sessionId);
    const token = await claim(db, newSession.join_code, team.id);
    await rpc(db, owner, 'start_session', [sessionId]);
    await reveal(db, token, 0);
    await submit(db, token, 0, 'incorrect code');
    await submit(db, token, 0, lanternTrail.puzzles[0].answers[0]);
    const { rows } = await db.query(
      'select payload, event, topic from realtime.sent where topic = $1 order by id', [`session:${sessionId}`],
    );
    expect(rows).toEqual(Array.from({ length: 5 }, () => ({
      payload: { session_id: sessionId }, event: 'changed', topic: `session:${sessionId}`,
    })));
  });

  it.each(['anon', 'authenticated'] as const)('denies %s EXECUTE on every private function', async (role) => {
    const { rows } = await db.query<{ function_name: string; can_execute: boolean }>(
      `select p.oid::regprocedure::text as function_name, has_function_privilege($1, p.oid, 'EXECUTE') as can_execute
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private'`, [role],
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.filter((row) => row.can_execute)).toEqual([]);
    await expect(asRole(db, role === 'anon' ? anon : owner, () => db.query(
      'select private.player_state($1)', [teams[0].id],
    ))).rejects.toMatchObject({ code: '42501' });
  });
});
