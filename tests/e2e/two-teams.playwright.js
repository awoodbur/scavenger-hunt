// Browser E2E for the player app (run via Playwright MCP `browser_run_code` with this file, or adapt to @playwright/test).
// Requires: `node tests/e2e/mock-supabase.ts` and
//           `VITE_SUPABASE_URL=http://localhost:54399 VITE_SUPABASE_ANON_KEY=mock npx vite --port 5199`.
// Two teams play the example hunt in opposite directions; every RPC response is scanned for secrets.
async (page) => {
  const MOCK = 'http://localhost:54399';
  const APP = 'http://localhost:5199';
  const state = await (await fetch(`${MOCK}/mock/reseed?teams=2`)).json();
  const browser = page.context().browser();
  const ctxA = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const ctxB = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const A = await ctxA.newPage();
  const B = await ctxB.newPage();

  const SECRETS = ['ember', 'compass', 'polar star', 'thistle', 'homeward', 'masking tape', 'token_hash', 'setup_notes', 'answers'];
  const leaks = [];
  for (const p of [A, B]) {
    p.on('response', async (r) => {
      if (!r.url().includes('/rest/v1/rpc/')) return;
      const body = (await r.text().catch(() => '')).toLowerCase();
      for (const s of SECRETS) if (body.includes(s)) leaks.push(`${r.url().split('/').pop()}: ${s}`);
    });
  }

  const ANSWERS = {
    'Where the Morning Begins': ' EMBER ',
    'The Paper Forest': 'compass',
    'Cold Storage': 'polar   star',
    'Garden Guardian': 'Thistle',
    'The Final Light': 'homeward',
  };
  const seen = { A: [], B: [] };

  for (const [p, team] of [[A, 'Red Foxes'], [B, 'Blue Owls']]) {
    await p.goto(`${APP}/join/${state.joinCode}`);
    await p.getByRole('button', { name: new RegExp(team) }).click();
    await p.waitForURL('**/play');
    await p.getByText("You're in").waitFor();
  }
  await fetch(`${MOCK}/mock/start`);
  // Lobby polls every 5s; the clue must appear without a manual refresh.
  await A.getByText('Clue 1').waitFor({ timeout: 10000 });
  await B.getByText('Clue 1').waitFor({ timeout: 10000 });

  // Team B: one wrong code (+10s) and one hint (+60s).
  await B.getByPlaceholder('Type the code').fill('nope');
  await B.getByRole('button', { name: 'Unlock' }).click();
  await B.getByText(/Not quite/).waitFor();
  await B.getByRole('button', { name: /Need a hint/ }).click();
  await B.getByRole('button', { name: 'Reveal hint' }).click();
  await B.getByText('Hint', { exact: true }).waitFor();

  async function solve(p, key) {
    for (let i = 0; i < 5; i++) {
      const title = (await p.locator('article h1').textContent()).trim();
      seen[key].push(title);
      if (i === 2) {
        await p.reload(); // refresh mid-hunt must keep progress
        await p.getByText(`Clue ${i + 1}`).waitFor();
      }
      await p.getByPlaceholder('Type the code').fill(ANSWERS[title]);
      await p.getByRole('button', { name: 'Unlock' }).click();
      if (i < 4) await p.getByText(`Clue ${i + 2}`).waitFor({ timeout: 8000 });
    }
    await p.getByText(/Trail complete!|Your team wins|place/).first().waitFor({ timeout: 8000 });
  }
  await solve(A, 'A');
  await solve(B, 'B');
  await A.getByText('Final standings').first().waitFor({ timeout: 20000 });
  await B.getByText('Final standings').first().waitFor({ timeout: 20000 });
  const winnerText = await A.getByRole('heading', { level: 1 }).first().textContent();

  const host = await (await fetch(`${MOCK}/mock/host`)).json();
  await ctxA.close();
  await ctxB.close();
  const expectedB = ['The Final Light', 'Garden Guardian', 'Cold Storage', 'The Paper Forest', 'Where the Morning Begins'];
  const ok =
    JSON.stringify(seen.A) === JSON.stringify([...expectedB].reverse()) &&
    JSON.stringify(seen.B) === JSON.stringify(expectedB) &&
    host.session.status === 'finished' &&
    host.standings[1].penalty_seconds === 70 &&
    leaks.length === 0;
  return {
    ok,
    seen,
    winnerText,
    status: host.session.status,
    standings: host.standings.map((s) => [s.rank, s.name, s.raw_seconds, s.penalty_seconds, s.total_seconds]),
    leaks,
  };
}
