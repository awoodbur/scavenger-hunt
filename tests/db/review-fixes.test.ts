// Regression tests for findings from the independent security/correctness review.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, createUser, host, rpc, type Db } from './harness';
import { claim, createSession, exampleConfig, getHostSession, insertHunt, playerState, submit } from './fixtures';

describe('review fixes', () => {
  let db: Db;
  let owner: ReturnType<typeof host>;
  let huntId: string;

  beforeAll(async () => {
    db = await createDb();
    owner = host(await createUser(db, 'review@example.test'));
    ({ huntId } = await insertHunt(db, owner));
  });
  afterAll(async () => {
    await db?.close();
  });

  async function threeTeams() {
    const sessionId = await createSession(db, owner, huntId, {
      ...exampleConfig,
      teams: [
        { name: 'A', color: '#111111', order_mode: 'forward' },
        { name: 'B', color: '#222222', order_mode: 'reverse' },
        { name: 'Empty', color: '#333333', order_mode: 'forward' },
      ],
    });
    const { session, teams } = await getHostSession(db, owner, sessionId);
    const tokenA = await claim(db, session.join_code, teams[0].id);
    const tokenB = await claim(db, session.join_code, teams[1].id);
    await rpc(db, owner, 'start_session', [sessionId]);
    return { sessionId, teams, tokenA, tokenB };
  }

  it('does not charge a retried identical wrong guess twice', async () => {
    const { tokenA } = await threeTeams();
    await submit(db, tokenA, 0, 'nope');
    const retry = await submit(db, tokenA, 0, '  NOPE ');
    expect(retry).toMatchObject({ result: 'incorrect', state: { team: { wrong_attempts: 1, solved: 0 } } });
    await submit(db, tokenA, 0, 'different');
    expect((await playerState(db, tokenA)).team.wrong_attempts).toBe(2);
  });

  it('excludes empty (unclaimed) slots from standings and refuses to advance them', async () => {
    const { sessionId, teams } = await threeTeams();
    expect(await rpc(db, owner, 'host_advance_team', [teams[2].id, 0])).toEqual({ result: 'not_joined' });
    const { standings } = await getHostSession(db, owner, sessionId);
    expect(standings.map((s: { name: string }) => s.name).sort()).toEqual(['A', 'B']);
  });

  it('rejects gameplay after the host ends the game and finalizes when all joined teams finish', async () => {
    const { sessionId, tokenA, tokenB, teams } = await threeTeams();
    for (let step = 0; step < 5; step++) await rpc(db, owner, 'host_advance_team', [teams[0].id, step]);
    let s = await getHostSession(db, owner, sessionId);
    expect(s.session.status).toBe('active');
    await rpc(db, owner, 'end_session', [sessionId]);
    expect(await submit(db, tokenB, 0, 'homeward')).toMatchObject({ result: 'not_active' });
    s = await getHostSession(db, owner, sessionId);
    expect(s.standings[0]).toMatchObject({ name: 'A', rank: 1, finished: true });
    expect(s.standings[1]).toMatchObject({ name: 'B', finished: false, total_seconds: null });
    expect((await playerState(db, tokenA)).session.status).toBe('finished');
  });

  it('host cannot issue a team link for a finished session', async () => {
    const { sessionId, teams } = await threeTeams();
    await rpc(db, owner, 'cancel_session', [sessionId]);
    await expect(rpc(db, owner, 'host_issue_team_token', [teams[2].id])).rejects.toThrow(/session_not_running/);
  });

  it('caps penalties and computes them without integer overflow', async () => {
    const sessionId = await createSession(db, owner, huntId, {
      ...exampleConfig,
      hint_penalty_seconds: 999999,
      wrong_penalty_seconds: 999999,
    });
    const { session } = await getHostSession(db, owner, sessionId);
    expect(session.hint_penalty_seconds).toBe(3600);
    await db.query(`update public.teams set wrong_attempts = 2000000, claimed_at = now() where session_id = $1`, [sessionId]);
    const { standings } = await getHostSession(db, owner, sessionId);
    expect(Number(standings[0].penalty_seconds)).toBe(2000000 * 3600);
  });

  it('rejects launching with an over-long accepted answer', async () => {
    const { rows } = await db.query<{ id: string }>(`select id from public.puzzles where hunt_id = $1 order by position limit 1`, [huntId]);
    const original = (await db.query<{ answers: string[] }>(`select answers from public.puzzles where id = $1`, [rows[0].id])).rows[0].answers;
    await db.query(`update public.puzzles set answers = array[repeat('x', 201)] where id = $1`, [rows[0].id]);
    await expect(createSession(db, owner, huntId, exampleConfig)).rejects.toThrow(/answer_too_long/);
    await db.query(`update public.puzzles set answers = $2 where id = $1`, [rows[0].id, original]);
  });
});
