// Shared contracts. Row types mirror supabase/migrations; RPC payloads mirror the jsonb they return.

export type OrderMode = 'forward' | 'reverse' | 'random' | 'custom';
export type SessionStatus = 'lobby' | 'active' | 'finished' | 'cancelled';

export interface TeamConfig {
  name: string;
  color: string; // #rrggbb
  order_mode: OrderMode;
  custom_order?: number[]; // permutation of 0..n-1 (puzzle indexes in hunt order)
}

export interface HuntSettings {
  teams?: TeamConfig[];
  hints_enabled?: boolean;
  hint_penalty_seconds?: number;
  wrong_penalty_seconds?: number;
  /** The last puzzle is a finale: reverse/shuffled orders keep it last for every team. */
  final_fixed?: boolean;
}

/** Puzzle order for a team, mirroring create_session (used for previews in the launch screen). */
export function orderFor(mode: OrderMode, n: number, finalFixed: boolean): number[] | null {
  const free = finalFixed && n > 1 ? n - 1 : n;
  const head = Array.from({ length: free }, (_, i) => i);
  const tail = Array.from({ length: n - free }, (_, i) => free + i);
  if (mode === 'forward') return [...head, ...tail];
  if (mode === 'reverse') return [...head.reverse(), ...tail];
  return null; // shuffled is decided by the server; custom is the host's own list
}

/** Moves the finale to the end of a custom order (no-op when it is already there). */
export function pinFinale(order: number[], n: number): number[] {
  return [...order.filter((i) => i !== n - 1), n - 1];
}

/** A hunt's scoring rules with defaults filled in. Used by the editor, playtest and launch. */
export function scoringOf(s: HuntSettings) {
  return {
    hints_enabled: s.hints_enabled ?? true,
    hint_penalty_seconds: s.hint_penalty_seconds ?? 60,
    wrong_penalty_seconds: s.wrong_penalty_seconds ?? 0,
  };
}

export interface SessionConfig {
  teams: TeamConfig[];
  hints_enabled: boolean;
  hint_penalty_seconds: number;
  wrong_penalty_seconds: number;
  is_preview?: boolean;
  final_fixed?: boolean;
}

export interface Hunt {
  id: string;
  owner_id: string;
  title: string;
  description: string;
  settings: HuntSettings;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Puzzle {
  id: string;
  hunt_id: string;
  position: number;
  title: string;
  content: string; // sanitized HTML
  image_url: string | null;
  answers: string[];
  hint: string | null;
  setup_notes: string;
  created_at: string;
  updated_at: string;
}

export interface SessionRow {
  id: string;
  hunt_id: string | null;
  owner_id: string;
  title: string;
  join_code: string;
  status: SessionStatus;
  is_preview: boolean;
  hints_enabled: boolean;
  hint_penalty_seconds: number;
  wrong_penalty_seconds: number;
  puzzle_count: number;
  created_at: string;
  started_at: string | null;
  ended_at: string | null;
}

export interface Standing {
  team_id: string;
  name: string;
  color: string;
  rank: number;
  solved: number;
  finished: boolean;
  raw_seconds: number | null;
  penalty_seconds: number;
  total_seconds: number | null;
  hints_used: number;
  wrong_attempts: number;
}

// ---- host RPC: get_host_session
export interface HostSessionPuzzle {
  idx: number;
  title: string;
  content: string;
  image_url: string | null;
  hint: string | null;
  setup_notes: string;
  answers: string[];
}
export interface HostTeam {
  id: string;
  slot: number;
  name: string;
  color: string;
  puzzle_order: number[];
  claimed: boolean;
  current_step: number;
  hints_used: number;
  wrong_attempts: number;
  finished_at: string | null;
  last_progress_at: string | null;
  penalty_seconds: number;
}
export interface HostAttempt {
  team_id: string;
  step: number;
  answer: string;
  correct: boolean;
  created_at: string;
}
export interface HostSessionState {
  session: SessionRow & { server_now: string };
  puzzles: HostSessionPuzzle[];
  teams: HostTeam[];
  attempts: HostAttempt[];
  standings: Standing[];
}

// ---- player RPCs
export interface LobbyInfo {
  title: string;
  status: SessionStatus;
  puzzle_count: number;
  teams: { id: string; name: string; color: string; claimed: boolean }[];
}

export interface PlayerState {
  server_now: string;
  session: {
    id: string;
    title: string;
    status: SessionStatus;
    is_preview: boolean;
    started_at: string | null;
    ended_at: string | null;
    puzzle_count: number;
    hints_enabled: boolean;
    hint_penalty_seconds: number;
    wrong_penalty_seconds: number;
  };
  team: {
    id: string;
    name: string;
    color: string;
    solved: number;
    finished_at: string | null;
    hints_used: number;
    wrong_attempts: number;
    penalty_seconds: number;
    elapsed_seconds: number;
  };
  puzzle: null | {
    step: number;
    title: string;
    content: string;
    image_url: string | null;
    has_hint: boolean;
    hint: string | null;
  };
  teams: { id: string; name: string; color: string; solved: number; finished: boolean; is_me: boolean }[];
  standings: Standing[];
}

export type SubmitResult = 'correct' | 'incorrect' | 'stale' | 'rate_limited' | 'not_active' | 'finished';
export interface SubmitResponse {
  result: SubmitResult;
  retry_after?: number;
  state: PlayerState;
}
export interface HintResponse {
  result: 'revealed' | 'unavailable';
  state: PlayerState;
}

// ---- JSON import/export
export const HUNT_FORMAT = 'scavenger-hunt/v1';
export interface HuntExport {
  format: typeof HUNT_FORMAT;
  hunt: { title: string; description: string; settings: HuntSettings };
  puzzles: {
    title: string;
    content: string;
    image_url: string | null;
    answers: string[];
    hint: string | null;
    setup_notes: string;
  }[];
}
