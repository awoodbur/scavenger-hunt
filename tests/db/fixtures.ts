import { readFileSync } from 'node:fs';
import type {
  HintResponse, HostSessionState, HuntExport, LobbyInfo, PlayerState, SessionConfig, SubmitResponse,
} from '../../src/lib/types';
import { anon, asRole, host, rpc, type Db } from './harness';

export const lanternTrail: HuntExport = JSON.parse(
  readFileSync(new URL('../../examples/lantern-trail.json', import.meta.url), 'utf8'),
);

export const exampleConfig: SessionConfig = {
  teams: lanternTrail.hunt.settings.teams!,
  hints_enabled: true,
  hint_penalty_seconds: 60,
  wrong_penalty_seconds: 10,
};

export async function insertHunt(db: Db, owner: ReturnType<typeof host>, template = lanternTrail) {
  return asRole(db, owner, async () => {
    const { title, description, settings } = template.hunt;
    const { rows: [hunt] } = await db.query<{ id: string }>(
      'insert into public.hunts (title, description, settings) values ($1, $2, $3) returning id',
      [title, description, settings],
    );
    const puzzleIds: string[] = [];
    for (const [position, puzzle] of template.puzzles.entries()) {
      const { rows: [row] } = await db.query<{ id: string }>(
        `insert into public.puzzles (hunt_id, position, title, content, image_url, answers, hint, setup_notes)
         values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
        [hunt.id, position, puzzle.title, puzzle.content, puzzle.image_url,
          puzzle.answers, puzzle.hint, puzzle.setup_notes],
      );
      puzzleIds.push(row.id);
    }
    return { huntId: hunt.id, puzzleIds };
  });
}

export function createSession(
  db: Db, owner: ReturnType<typeof host>, huntId: string, config: SessionConfig = exampleConfig,
) {
  return rpc<string>(db, owner, 'create_session', [huntId, config]);
}

export function getHostSession(db: Db, owner: ReturnType<typeof host>, sessionId: string) {
  return rpc<HostSessionState>(db, owner, 'get_host_session', [sessionId]);
}

export function lookup(db: Db, code: string) {
  return rpc<LobbyInfo | null>(db, anon, 'lookup_session', [code]);
}

export function claim(db: Db, code: string, teamId: string) {
  return rpc<string>(db, anon, 'claim_team', [code, teamId]);
}

export function playerState(db: Db, token: string) {
  return rpc<PlayerState>(db, anon, 'get_player_state', [token]);
}

export function submit(db: Db, token: string, step: number, answer: string) {
  return rpc<SubmitResponse>(db, anon, 'submit_answer', [token, step, answer]);
}

export function reveal(db: Db, token: string, step: number) {
  return rpc<HintResponse>(db, anon, 'reveal_hint', [token, step]);
}
