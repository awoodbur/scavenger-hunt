import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, createUser, host, rpc, type Db } from './harness';
import {
  claim, createSession, exampleConfig, getHostSession, insertHunt, lanternTrail, lookup, playerState, reveal, submit,
} from './fixtures';

describe('Lantern Trail end to end', () => {
  let db: Db;
  let owner: ReturnType<typeof host>;
  let huntId: string;

  beforeAll(async () => {
    db = await createDb();
    owner = host(await createUser(db, 'trail@example.test'));
    ({ huntId } = await insertHunt(db, owner));
  });

  afterAll(async () => { await db?.close(); });

  it('runs forward and reverse teams to completion and ranks them by time including penalties', async () => {
    const sessionId = await createSession(db, owner, huntId);
    const { session: { join_code: code } } = await getHostSession(db, owner, sessionId);
    const lobby = await lookup(db, ` ${code.toLowerCase()} `);
    expect(lobby).toMatchObject({
      title: lanternTrail.hunt.title, status: 'lobby', puzzle_count: 5,
      teams: exampleConfig.teams.map(({ name, color }) => ({ name, color, claimed: false })),
    });
    const [teamA, teamB] = lobby!.teams;
    const tokenA = await claim(db, code, teamA.id);
    const tokenB = await claim(db, code, teamB.id);
    expect((await lookup(db, code))?.teams.map((team) => team.claimed)).toEqual([true, true]);
    await rpc(db, owner, 'start_session', [sessionId]);

    async function solveTrail(token: string, order: number[], useHintAndMiss: boolean) {
      for (const [step, index] of order.entries()) {
        const puzzle = lanternTrail.puzzles[index];
        const state = await playerState(db, token);
        expect(state.session.status).toBe('active');
        expect(state.team.solved).toBe(step);
        expect(state.puzzle).toEqual({
          step, title: puzzle.title, content: puzzle.content, image_url: puzzle.image_url,
          has_hint: true, hint: null,
        });
        for (const other of lanternTrail.puzzles.filter((_, i) => i !== index)) {
          expect(JSON.stringify(state)).not.toContain(other.title);
        }
        if (step === 0 && useHintAndMiss) {
          expect(await reveal(db, token, step)).toMatchObject({
            result: 'revealed', state: { puzzle: { hint: puzzle.hint }, team: { hints_used: 1 } },
          });
          expect(await submit(db, token, step, 'incorrect code')).toMatchObject({
            result: 'incorrect', state: { team: { solved: 0, wrong_attempts: 1 } },
          });
        }
        const solved = await submit(db, token, step, puzzle.answers[0]);
        expect(solved).toMatchObject({ result: 'correct', state: { team: { solved: step + 1 } } });
        expect(solved.state.puzzle?.title ?? null).toBe(
          step < order.length - 1 ? lanternTrail.puzzles[order[step + 1]].title : null,
        );
      }
    }

    await solveTrail(tokenA, [0, 1, 2, 3, 4], false);
    expect(await playerState(db, tokenA)).toMatchObject({
      session: { status: 'active' }, team: { solved: 5, finished_at: expect.any(String) }, puzzle: null,
    });
    await solveTrail(tokenB, [4, 3, 2, 1, 0], true);
    expect(await playerState(db, tokenB)).toMatchObject({
      session: { status: 'finished', ended_at: expect.any(String) },
      team: { solved: 5, finished_at: expect.any(String) }, puzzle: null,
    });

    // Team B was faster on raw time, but its hint and wrong answer put Team A first.
    const startedAt = '2026-01-01T12:00:00Z';
    await db.query('update public.sessions set started_at = $2 where id = $1', [sessionId, startedAt]);
    await db.query('update public.teams set finished_at = $2 where id = $1', [teamA.id, '2026-01-01T12:02:00Z']);
    await db.query('update public.teams set finished_at = $2 where id = $1', [teamB.id, '2026-01-01T12:01:30Z']);
    const standings = [
      {
        team_id: teamA.id, name: teamA.name, color: teamA.color, rank: 1, solved: 5, finished: true,
        raw_seconds: 120, penalty_seconds: 0, total_seconds: 120, hints_used: 0, wrong_attempts: 0,
      },
      {
        team_id: teamB.id, name: teamB.name, color: teamB.color, rank: 2, solved: 5, finished: true,
        raw_seconds: 90, penalty_seconds: 70, total_seconds: 160, hints_used: 1, wrong_attempts: 1,
      },
    ];
    expect(await getHostSession(db, owner, sessionId)).toMatchObject({ session: { status: 'finished' }, standings });
    expect((await playerState(db, tokenA)).standings).toEqual(standings);
    expect((await playerState(db, tokenB)).standings).toEqual(standings);
  });

  it('assigns a full random permutation and preserves the supplied custom permutation', async () => {
    const customOrder = [3, 1, 4, 0, 2];
    const sessionId = await createSession(db, owner, huntId, {
      ...exampleConfig,
      teams: [
        { ...exampleConfig.teams[0], order_mode: 'random' },
        { ...exampleConfig.teams[1], order_mode: 'custom', custom_order: customOrder },
      ],
    });
    const { teams: [random, custom] } = await getHostSession(db, owner, sessionId);
    expect(random.puzzle_order.toSorted((a, b) => a - b)).toEqual([0, 1, 2, 3, 4]);
    expect(custom.puzzle_order).toEqual(customOrder);
  });

  it.each([
    { reason: 'duplicate index', order: [0, 1, 2, 3, 3] },
    { reason: 'missing index', order: [0, 1, 2, 3] },
    { reason: 'out-of-range index', order: [0, 1, 2, 3, 5] },
  ])('rejects an invalid custom order with a $reason and rolls back session creation', async ({ order }) => {
    const listSessions = () => db.query('select id from public.sessions where hunt_id = $1 order by id', [huntId]);
    const before = await listSessions();
    await expect(createSession(db, owner, huntId, {
      ...exampleConfig,
      teams: [
        exampleConfig.teams[0],
        { ...exampleConfig.teams[1], order_mode: 'custom', custom_order: order },
      ],
    })).rejects.toMatchObject({ code: '22023', message: 'invalid_custom_order' });
    expect((await listSessions()).rows).toEqual(before.rows);
  });
});
