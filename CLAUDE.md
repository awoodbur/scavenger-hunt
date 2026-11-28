# Scavenger Hunt Platform

React + Vite + TS + Tailwind v4 frontend; Supabase (Postgres/Auth/Storage/Realtime) backend; Vercel hosting.

## Architecture
- **Templates**: `hunts`, `puzzles` — host-owned, edited directly via supabase-js under RLS.
- **Sessions**: `create_session` RPC snapshots puzzles (answers normalized) into `session_puzzles` and creates `teams` with per-team `puzzle_order`. Template edits never touch sessions.
- **Players are anonymous**. They hold a 64-hex team token (localStorage `sh:token`). Only `token_hash` (sha256) is stored. All player access goes through SECURITY DEFINER RPCs: `lookup_session`, `claim_team`, `get_player_state`, `submit_answer`, `reveal_hint`. anon has **no table grants**.
- **Progress**: `teams.current_step` = puzzles solved. Submissions lock the team row (`FOR UPDATE`) and must pass `p_step = current_step`, so duplicates/races return `stale` and can never skip.
- **Timing**: server `now()` only. Score = (finished_at − started_at) + hints×hint_penalty + wrong×wrong_penalty.
- **Realtime**: DB calls `realtime.send` on public topic `session:<id>` with no game data; clients refetch via RPC (plus 15s polling fallback).
- Helpers live in schema `private` (not exposed by PostgREST).

## Layout
- `supabase/migrations/` — schema, RLS, RPCs (source of truth). `supabase/seed.sql` local demo data.
- `src/lib/types.ts` — shared contracts for RPC payloads. `src/lib/api.ts` — typed RPC wrappers.
- `src/pages/host/*` host app, `src/pages/play/*` player app.
- `tests/db/` — PGlite-based tests that run the real migrations with Supabase stubs (`harness.ts`).

## Commands
`npm run dev | build | lint | typecheck | test`
