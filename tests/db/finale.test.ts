// final_fixed keeps the last puzzle last for reverse and shuffled teams.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, createUser, host, rpc, type Db } from './harness';
import { createSession, exampleConfig, getHostSession, insertHunt } from './fixtures';
import type { TeamConfig } from '../../src/lib/types';

describe('fixed finale', () => {
  let db: Db;
  let owner: ReturnType<typeof host>;
  let huntId: string;

  beforeAll(async () => {
    db = await createDb();
    owner = host(await createUser(db, 'finale@example.test'));
    ({ huntId } = await insertHunt(db, owner));
  });
  afterAll(async () => { await db?.close(); });

  const teams: TeamConfig[] = [
    { name: 'Fwd', color: '#111111', order_mode: 'forward' as const },
    { name: 'Rev', color: '#222222', order_mode: 'reverse' as const },
    ...Array.from({ length: 6 }, (_, i) => ({ name: `Rnd${i}`, color: '#333333', order_mode: 'random' as const })),
  ];

  async function orders(final_fixed: boolean | undefined) {
    const id = await createSession(db, owner, huntId, { ...exampleConfig, teams, final_fixed });
    const { teams: rows } = await getHostSession(db, owner, id);
    return Object.fromEntries(rows.map((t: { name: string; puzzle_order: number[] }) => [t.name, t.puzzle_order]));
  }

  it('reverses and shuffles only the puzzles before the finale', async () => {
    const o = await orders(true);
    expect(o.Fwd).toEqual([0, 1, 2, 3, 4]);
    expect(o.Rev).toEqual([3, 2, 1, 0, 4]);
    for (let i = 0; i < 6; i++) {
      expect(o[`Rnd${i}`].at(-1)).toBe(4);
      expect([...o[`Rnd${i}`]].sort()).toEqual([0, 1, 2, 3, 4]);
    }
  });

  it('keeps the old behaviour when the finale is not fixed', async () => {
    expect((await orders(undefined)).Rev).toEqual([4, 3, 2, 1, 0]);
    expect((await orders(false)).Rev).toEqual([4, 3, 2, 1, 0]);
  });

  it('still lets the host call create_session with the same signature', async () => {
    await expect(rpc(db, owner, 'create_session', [huntId, { ...exampleConfig, final_fixed: true }])).resolves.toBeTruthy();
  });
});
