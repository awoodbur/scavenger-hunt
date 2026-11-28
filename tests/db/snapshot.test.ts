import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asRole, createDb, createUser, host, rpc, type Db } from './harness';
import { claim, createSession, exampleConfig, getHostSession, insertHunt, lanternTrail, playerState, submit } from './fixtures';

describe('session snapshots', () => {
  let db: Db;
  let owner: ReturnType<typeof host>;

  beforeAll(async () => {
    db = await createDb();
    owner = host(await createUser(db, 'snapshot@example.test'));
  });

  afterAll(async () => { await db?.close(); });

  it('keeps the original session_puzzles and playable answers after template edits and deletion', async () => {
    const { huntId, puzzleIds } = await insertHunt(db, owner);
    const sessionId = await createSession(db, owner, huntId);
    const readSnapshot = async () => (await asRole(db, owner, () => db.query(
      'select * from public.session_puzzles where session_id = $1 order by idx', [sessionId],
    ))).rows;
    const original = await readSnapshot();
    expect(original).toHaveLength(5);
    expect(original[0]).toMatchObject({ idx: 0, title: lanternTrail.puzzles[0].title });
    expect(original[0]).toEqual(expect.objectContaining({ answers: expect.arrayContaining(['ember', 'embers']) }));

    await asRole(db, owner, async () => {
      const edited = await db.query(
        `update public.puzzles set title = 'Edited title', content = '<p>Edited clue</p>',
           hint = 'Edited hint', setup_notes = 'Edited notes', answers = array['new template answer']
         where id = $1 returning id`, [puzzleIds[0]],
      );
      expect(edited.rows).toEqual([{ id: puzzleIds[0] }]);
      const deleted = await db.query('delete from public.puzzles where id = $1 returning id', [puzzleIds[1]]);
      expect(deleted.rows).toEqual([{ id: puzzleIds[1] }]);
    });

    expect(await readSnapshot()).toEqual(original);
    const { session, teams } = await getHostSession(db, owner, sessionId);
    const token = await claim(db, session.join_code, teams[0].id);
    await rpc(db, owner, 'start_session', [sessionId]);
    expect((await playerState(db, token)).puzzle).toMatchObject({
      title: lanternTrail.puzzles[0].title, content: lanternTrail.puzzles[0].content,
    });
    expect((await submit(db, token, 0, 'new template answer')).result).toBe('incorrect');
    expect(await submit(db, token, 0, lanternTrail.puzzles[0].answers[1])).toMatchObject({
      result: 'correct', state: { puzzle: { step: 1, title: lanternTrail.puzzles[1].title } },
    });
    expect(await submit(db, token, 1, lanternTrail.puzzles[1].answers[0])).toMatchObject({
      result: 'correct', state: { team: { solved: 2 } },
    });
  });

  it('keeps a finished session and its standings after the host deletes the hunt', async () => {
    const [puzzle] = lanternTrail.puzzles;
    const { huntId } = await insertHunt(db, owner, { ...lanternTrail, puzzles: [puzzle] });
    const sessionId = await createSession(db, owner, huntId, { ...exampleConfig, teams: [exampleConfig.teams[0]] });
    const { session, teams: [team] } = await getHostSession(db, owner, sessionId);
    const token = await claim(db, session.join_code, team.id);
    await rpc(db, owner, 'start_session', [sessionId]);
    const finished = await submit(db, token, 0, puzzle.answers[0]);
    expect(finished).toMatchObject({ result: 'correct', state: { session: { status: 'finished' } } });
    expect(finished.state.standings).toMatchObject([{ team_id: team.id, rank: 1, solved: 1, finished: true }]);

    const deleted = await asRole(db, owner, () => db.query('delete from public.hunts where id = $1 returning id', [huntId]));
    expect(deleted.rows).toEqual([{ id: huntId }]);
    expect(await getHostSession(db, owner, sessionId)).toMatchObject({
      session: { id: sessionId, hunt_id: null, status: 'finished' },
      puzzles: [{ title: puzzle.title }],
      standings: finished.state.standings,
    });
    expect((await playerState(db, token)).standings).toEqual(finished.state.standings);
  });

  it('rejects a hunt with no puzzles', async () => {
    const { huntId } = await insertHunt(db, owner, { ...lanternTrail, puzzles: [] });
    await expect(createSession(db, owner, huntId)).rejects.toMatchObject({
      code: '22023', message: 'hunt_has_no_puzzles',
    });
  });

  it.each([
    { reason: 'empty', answers: [] },
    { reason: 'whitespace-only', answers: [' ', '  '] },
  ])('rejects a hunt with an $reason answer list on one puzzle', async ({ answers }) => {
    const [first, second] = lanternTrail.puzzles;
    const { huntId } = await insertHunt(db, owner, { ...lanternTrail, puzzles: [first, { ...second, answers }] });
    await expect(createSession(db, owner, huntId)).rejects.toMatchObject({
      code: '22023', message: 'puzzle_missing_answer',
    });
  });

  it('starts a preview active immediately with only the first configured team', async () => {
    const { huntId } = await insertHunt(db, owner);
    const sessionId = await createSession(db, owner, huntId, { ...exampleConfig, is_preview: true });
    const state = await getHostSession(db, owner, sessionId);
    expect(state).toMatchObject({
      session: { status: 'active', is_preview: true, started_at: expect.any(String), puzzle_count: 5 },
      teams: [{ slot: 0, name: exampleConfig.teams[0].name, claimed: false }],
    });
    const token = await rpc<string>(db, owner, 'host_issue_team_token', [state.teams[0].id]);
    expect(await playerState(db, token)).toMatchObject({
      session: { status: 'active', is_preview: true }, puzzle: { step: 0, title: lanternTrail.puzzles[0].title },
    });
  });
});
