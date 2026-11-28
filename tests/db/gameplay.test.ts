import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, createUser, host, rpc, type Db } from './harness';
import {
  claim, createSession, exampleConfig, getHostSession, insertHunt, lanternTrail, playerState, reveal, submit,
} from './fixtures';

describe('gameplay', () => {
  let db: Db;
  let owner: ReturnType<typeof host>;
  let huntId: string;
  const polar = lanternTrail.puzzles[2];

  beforeAll(async () => {
    db = await createDb();
    owner = host(await createUser(db, 'gameplay@example.test'));
    ({ huntId } = await insertHunt(db, owner));
  });

  afterAll(async () => { await db?.close(); });

  async function setup({ start = true, hintsEnabled = true } = {}) {
    const sessionId = await createSession(db, owner, huntId, {
      ...exampleConfig,
      teams: [{ ...exampleConfig.teams[0], order_mode: 'custom', custom_order: [2, 0, 1, 3, 4] }],
      hints_enabled: hintsEnabled,
    });
    const { session, teams: [team] } = await getHostSession(db, owner, sessionId);
    const token = await claim(db, session.join_code, team.id);
    if (start) await rpc(db, owner, 'start_session', [sessionId]);
    return { sessionId, teamId: team.id, token };
  }

  it('counts an incorrect answer without advancing and advances exactly once on a normalized match', async () => {
    const { token, sessionId } = await setup();
    const wrong = await submit(db, token, 0, 'incorrect code');
    expect(wrong).toMatchObject({
      result: 'incorrect',
      state: { team: { solved: 0, wrong_attempts: 1 }, puzzle: { step: 0, title: polar.title } },
    });
    const correct = await submit(db, token, 0, '  polar   STAR ');
    expect(correct).toMatchObject({
      result: 'correct',
      state: { team: { solved: 1, wrong_attempts: 1 }, puzzle: { step: 1, title: lanternTrail.puzzles[0].title } },
    });
    const { attempts } = await getHostSession(db, owner, sessionId);
    expect(attempts).toHaveLength(2);
    expect(attempts).toEqual(expect.arrayContaining([
      expect.objectContaining({ step: 0, correct: false, answer: 'incorrect code' }),
      expect.objectContaining({ step: 0, correct: true, answer: '  polar   STAR ' }),
    ]));
  });

  it('accepts an alternate answer and treats duplicate and future submissions as stale', async () => {
    const { token, sessionId } = await setup();
    expect(await submit(db, token, 2, polar.answers[0])).toMatchObject({
      result: 'stale', state: { team: { solved: 0, wrong_attempts: 0 }, puzzle: { step: 0 } },
    });
    expect(await submit(db, token, 0, 'polarstar')).toMatchObject({
      result: 'correct', state: { team: { solved: 1 } },
    });
    // Replay the same step as a second request would after the first releases its lock.
    expect(await submit(db, token, 0, 'polarstar')).toMatchObject({
      result: 'stale', state: { team: { solved: 1, wrong_attempts: 0 }, puzzle: { step: 1 } },
    });
    expect((await getHostSession(db, owner, sessionId)).attempts).toHaveLength(1);
  });

  it('rejects submissions before start and after cancellation without recording attempts', async () => {
    const { sessionId, token } = await setup({ start: false });
    expect(await submit(db, token, 0, polar.answers[0])).toMatchObject({
      result: 'not_active', state: { session: { status: 'lobby' }, team: { solved: 0 }, puzzle: null },
    });
    await rpc(db, owner, 'start_session', [sessionId]);
    await rpc(db, owner, 'cancel_session', [sessionId]);
    expect(await submit(db, token, 0, polar.answers[0])).toMatchObject({
      result: 'not_active', state: { session: { status: 'cancelled' }, team: { solved: 0 }, puzzle: null },
    });
    expect((await getHostSession(db, owner, sessionId)).attempts).toEqual([]);
  });

  it('rate limits the seventh attempt and accepts a submission once the oldest attempt expires', async () => {
    const { token, teamId, sessionId } = await setup();
    for (let attempt = 1; attempt <= 6; attempt++) {
      expect(await submit(db, token, 0, `incorrect code ${attempt}`)).toMatchObject({
        result: 'incorrect', state: { team: { solved: 0, wrong_attempts: attempt } },
      });
    }
    // Anchor the window without sleeping or depending on the speed of the first six RPCs.
    await db.query("update public.attempts set created_at = now() - interval '10 seconds' where team_id = $1", [teamId]);
    const limited = await submit(db, token, 0, polar.answers[0]);
    expect(limited).toMatchObject({
      result: 'rate_limited', state: { team: { solved: 0, wrong_attempts: 6 } },
    });
    expect(Number.isInteger(limited.retry_after)).toBe(true);
    expect(limited.retry_after).toBeGreaterThanOrEqual(1);
    expect(limited.retry_after).toBeLessThanOrEqual(20);
    expect((await getHostSession(db, owner, sessionId)).attempts).toHaveLength(6);

    await db.query(
      `update public.attempts set created_at = now() - interval '31 seconds'
       where id = (select min(id) from public.attempts where team_id = $1)`, [teamId],
    );
    expect(await submit(db, token, 0, polar.answers[0])).toMatchObject({
      result: 'correct', state: { team: { solved: 1, wrong_attempts: 6 } },
    });
    expect((await getHostSession(db, owner, sessionId)).attempts).toHaveLength(7);
  });

  it('reveals a hint once per step and restores the same progress on reconnect', async () => {
    const { token } = await setup();
    expect(await playerState(db, token)).toMatchObject({
      puzzle: { step: 0, has_hint: true, hint: null }, team: { hints_used: 0 },
    });
    await submit(db, token, 0, 'incorrect code');
    for (let repeat = 0; repeat < 2; repeat++) {
      expect(await reveal(db, token, 0)).toMatchObject({
        result: 'revealed',
        state: { puzzle: { has_hint: true, hint: polar.hint }, team: { hints_used: 1, penalty_seconds: 70 } },
      });
    }
    expect(await submit(db, token, 0, polar.answers[0])).toMatchObject({
      result: 'correct', state: { puzzle: { step: 1, hint: null } },
    });
    const beforeReconnect = await playerState(db, token);
    const reconnected = await playerState(db, token);
    expect(reconnected).toEqual({
      ...beforeReconnect,
      server_now: expect.any(String),
      team: { ...beforeReconnect.team, elapsed_seconds: expect.any(Number) },
    });
    expect(reconnected.team).toMatchObject({ solved: 1, hints_used: 1, wrong_attempts: 1 });
  });

  it('makes hint reveal unavailable when hints are disabled', async () => {
    const { token } = await setup({ hintsEnabled: false });
    expect(await reveal(db, token, 0)).toMatchObject({
      result: 'unavailable',
      state: { puzzle: { has_hint: false, hint: null }, team: { hints_used: 0, penalty_seconds: 0 } },
    });
  });

  it('advances the host-selected step once and records the solve as a host action', async () => {
    const { teamId, token } = await setup();
    expect(await rpc(db, owner, 'host_advance_team', [teamId, 1])).toEqual({ result: 'stale' });
    expect(await rpc(db, owner, 'host_advance_team', [teamId, 0])).toEqual({ result: 'advanced' });
    expect(await rpc(db, owner, 'host_advance_team', [teamId, 0])).toEqual({ result: 'stale' });
    expect(await playerState(db, token)).toMatchObject({
      team: { solved: 1, wrong_attempts: 0 }, puzzle: { step: 1, title: lanternTrail.puzzles[0].title },
    });
    const { rows } = await db.query(
      'select step, puzzle_idx, solved_by from public.team_steps where team_id = $1', [teamId],
    );
    expect(rows).toEqual([{ step: 0, puzzle_idx: 2, solved_by: 'host' }]);
  });

  it('does not advance when the host supplies a null expected step', async () => {
    const { teamId, token } = await setup();
    const result = await rpc(db, owner, 'host_advance_team', [teamId, null]);
    const state = await playerState(db, token);
    expect({ result, solved: state.team.solved }).toEqual({ result: { result: 'stale' }, solved: 0 });
  });
});
