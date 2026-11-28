# Lantern Trail

A reusable, multiplayer scavenger hunt platform. Hosts build hunts once and run them as live games; teams play on one phone each with no account or app install.

**Stack:** React + Vite + TypeScript, Tailwind CSS v4, Supabase (Postgres, Auth, Storage, Realtime, RPC), Vercel. Designed to sit inside the free tiers.

## How it works

- **Hunts** are templates: puzzles with rich-text clues, optional images, accepted codes, hints, and private hiding-spot notes. Reorder by dragging, import or export as JSON (`examples/lantern-trail.json`), and print clue cards plus a preparation sheet.
- **Launching a game** snapshots the hunt (content, normalized answers, scoring, and each team's puzzle order) into a session. Later edits never touch running or past games.
- **Players** scan the lobby QR code or enter the join code, then pick their team. The phone gets a random 256-bit team credential. Only its SHA-256 hash is stored. Players can only reach the database through five `SECURITY DEFINER` RPCs, which return the current clue and nothing further ahead.
- **Scoring** is computed on the server: final time = (finish − start) + hints × hint penalty + wrong codes × wrong-code penalty. The game finishes automatically when every team that joined has completed the trail, or when the host ends it.

## Local setup

```bash
npm install
cp .env.example .env.local      # fill in your Supabase URL + anon key
npm run dev                     # http://localhost:5173
```

### Option A: hosted Supabase (no Docker needed)

1. Create a free project at [supabase.com](https://supabase.com).
2. Apply the migrations, using either method:
   - CLI: `npx supabase login && npx supabase link --project-ref <ref> && npx supabase db push`
   - Dashboard: paste `supabase/migrations/20261128000001_schema.sql` and then `..._storage.sql` into the SQL editor and run them.
3. Go to **Project Settings → API** and copy the Project URL and the `anon` public key into `.env.local`. Never use the service-role key in the frontend.
4. Go to **Authentication → URL Configuration** and set Site URL to your app URL. Add `<app-url>/host` to the redirect URLs.
5. Optionally, under **Authentication → Providers → Email**, turn off "Confirm email" for faster testing.
6. Leave **Realtime → Settings → Allow public access** enabled (the default). Game pings use public broadcast topics that carry no game data.
7. Sign up in the app at `/host`, then choose **Import JSON** and pick `examples/lantern-trail.json`.

### Option B: local Supabase (needs Docker)

```bash
npx supabase start        # prints the local URL + anon key for .env.local
npx supabase db reset     # migrations + seed; demo host: host@example.com / lantern-demo
```

## Deploying to Vercel

1. Push the repo to GitHub and import it in Vercel (framework preset: Vite).
2. Add the environment variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
3. Deploy. `vercel.json` rewrites every route to the SPA.
4. Add the Vercel URL to the Supabase Auth Site URL and redirect URLs.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run build` | Type-check + production build |
| `npm run lint` / `npm run typecheck` | ESLint / TypeScript |
| `npm test` | Vitest: database tests + import/export unit tests |

### Tests

`tests/db/` runs the **real migrations** in [PGlite](https://pglite.dev) (Postgres compiled to WASM) with small stand-ins for Supabase's roles, `auth.uid()`, storage, realtime, and default grants. The tests cover gameplay, normalization, idempotency, rate limiting, hints, RLS/grant isolation, payload secrecy, snapshot immutability, and a full two-team game played in opposite directions.

Browser E2E (player UI against the real SQL): start `node tests/e2e/mock-supabase.ts`, run Vite with `VITE_SUPABASE_URL=http://localhost:54399 VITE_SUPABASE_ANON_KEY=mock npx vite --port 5199`, then run `tests/e2e/two-teams.playwright.js` with Playwright. It scans every player RPC response for secrets.

## Security model

- `anon` has **no table privileges**. Players use `lookup_session`, `claim_team`, `get_player_state`, `submit_answer`, and `reveal_hint`. Hosts edit templates directly under owner-only RLS. Host game actions are owner-checked RPCs. Internal helpers live in the unexposed `private` schema.
- Submissions lock the team row, then the session row, and must name the step being answered. Duplicates and races return `stale` instead of skipping. A resent identical wrong guess isn't charged twice. Each team gets at most 6 guesses per 30 seconds.
- Realtime messages only say "something changed" for a session. Clients then refetch through the RPCs. They also poll every 5–15s and when the tab regains focus or the network comes back.

### Known limitations (acceptable for the MVP)

- Anyone with the join code can claim any team that hasn't joined yet. If the wrong phone takes a team, the host can use **Move to new phone**, which invalidates the old credential.
- Puzzle images are in a public bucket under unguessable URLs. If a URL leaks, the image can be seen before its clue unlocks. Don't put answers in images.
- Anyone who knows a session's id can subscribe to or send to its broadcast topic. That reveals only activity timing, and clients limit refetches to one per second.
- Free-tier quotas (database size, storage, realtime messages) are not enforced per host.
