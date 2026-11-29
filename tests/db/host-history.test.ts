// The Games (history) page embeds teams under sessions. Hosts only hold column-level SELECT on
// teams, so the query must name granted columns rather than use an embedded count aggregate.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asRole, createDb, createUser, host, type Db } from './harness';
import { createSession, exampleConfig, insertHunt } from './fixtures';

describe('host history query', () => {
  let db: Db;
  let uid: string;

  beforeAll(async () => {
    db = await createDb();
    uid = await createUser(db, 'history@example.test');
    const owner = host(uid);
    const { huntId } = await insertHunt(db, owner);
    await createSession(db, owner, huntId, exampleConfig);
  });
  afterAll(async () => { await db?.close(); });

  it('can list own team ids but cannot expand teams.* or read token_hash', async () => {
    const owner = host(uid);
    const ids = await asRole(db, owner, () => db.query('select id from public.teams'));
    expect(ids.rows).toHaveLength(exampleConfig.teams.length);
    // Anything that expands teams.* (as PostgREST can for embedded aggregates) is denied.
    await expect(asRole(db, owner, () => db.query('select count(*) from (select t.* from public.teams t) x'))).rejects.toThrow(/permission denied/);
    await expect(asRole(db, owner, () => db.query('select token_hash from public.teams'))).rejects.toThrow(/permission denied/);
  });
});
