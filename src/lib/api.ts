import { supabase } from './supabase';
import type {
  HintResponse,
  HostSessionState,
  LobbyInfo,
  PlayerState,
  SessionConfig,
  SubmitResponse,
} from './types';

export class ApiError extends Error {
  code: string;
  constructor(code: string, message?: string) {
    super(message ?? code);
    this.code = code;
  }
}

const FRIENDLY: Record<string, string> = {
  invalid_token: 'This phone is no longer linked to a team.',
  team_unavailable: 'That team was just claimed by another phone. Pick a different team.',
  hunt_has_no_puzzles: 'Add at least one puzzle before launching.',
  puzzle_missing_answer: 'Every puzzle needs at least one accepted answer before launching.',
  invalid_custom_order: 'Each custom order must use every puzzle exactly once.',
  invalid_team_name: 'Team names need 1–40 characters.',
  invalid_team_color: 'Pick a color for every team.',
  invalid_team_count: 'Use between 1 and 20 teams.',
  answer_too_long: 'Accepted answers must be 200 characters or fewer.',
  session_not_running: 'This game has already ended.',
  session_not_in_lobby: 'This game has already started.',
  session_not_found: 'Game not found.',
};

export function friendlyError(e: unknown): string {
  if (e instanceof ApiError) return FRIENDLY[e.code] ?? e.message;
  if (e instanceof Error) return e.message;
  return 'Something went wrong. Check your connection and try again.';
}

async function call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    const code = /^[a-z_]+$/.test(error.message) ? error.message : 'request_failed';
    throw new ApiError(code, code === 'request_failed' ? error.message : undefined);
  }
  return data as T;
}

// ---- player (anonymous)
export const lookupSession = (code: string) => call<LobbyInfo | null>('lookup_session', { p_join_code: code });
export const claimTeam = (code: string, teamId: string) =>
  call<string>('claim_team', { p_join_code: code, p_team: teamId });
export const getPlayerState = (token: string) => call<PlayerState>('get_player_state', { p_token: token });
export const submitAnswer = (token: string, step: number, answer: string) =>
  call<SubmitResponse>('submit_answer', { p_token: token, p_step: step, p_answer: answer });
export const revealHint = (token: string, step: number) =>
  call<HintResponse>('reveal_hint', { p_token: token, p_step: step });

// ---- host
export const createSession = (huntId: string, config: SessionConfig) =>
  call<string>('create_session', { p_hunt_id: huntId, p_config: config });
export const startSession = (id: string) => call<void>('start_session', { p_session: id });
export const cancelSession = (id: string) => call<void>('cancel_session', { p_session: id });
export const endSession = (id: string) => call<void>('end_session', { p_session: id });
export const getHostSession = (id: string) => call<HostSessionState>('get_host_session', { p_session: id });
export const hostAdvanceTeam = (teamId: string, expectedStep: number) =>
  call<{ result: string }>('host_advance_team', { p_team: teamId, p_expected_step: expectedStep });
export const hostIssueTeamToken = (teamId: string) => call<string>('host_issue_team_token', { p_team: teamId });
