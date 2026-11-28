import { describe, expect, it } from 'vitest';
import { createDb } from './harness';

describe('migrations', () => {
  it('apply cleanly', async () => {
    const db = await createDb();
    const { rows } = await db.query<{ n: string }>(`select count(*)::text n from pg_tables where schemaname='public'`);
    expect(Number(rows[0].n)).toBe(7);
  });
});
