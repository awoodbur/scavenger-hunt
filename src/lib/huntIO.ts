import { sanitizeHtml } from './format';
import { HUNT_FORMAT, type Hunt, type HuntExport, type HuntSettings, type Puzzle, type TeamConfig } from './types';

export function exportHunt(hunt: Pick<Hunt, 'title' | 'description' | 'settings'>, puzzles: Puzzle[]): HuntExport {
  const { title, description, settings } = hunt;
  return {
    format: HUNT_FORMAT,
    hunt: { title, description, settings },
    puzzles: [...puzzles]
      .sort((a, b) => a.position - b.position)
      .map(({ title, content, image_url, answers, hint, setup_notes }) => ({
        title, content, image_url, answers, hint, setup_notes,
      })),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readText(value: unknown, label: string, max: number): string {
  if (typeof value !== 'string' || value.length > max) {
    throw new Error(`${label} must be a string of at most ${max} characters`);
  }
  return value;
}

function isHttpUrl(value: unknown): value is string {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value)) return false;
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

function readTeam(value: unknown): TeamConfig | undefined {
  if (!isRecord(value)) return;
  const { name, color, order_mode, custom_order } = value;
  if (typeof name !== 'string' || !name.trim() || name.length > 40) return;
  if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) return;
  if (order_mode !== 'forward' && order_mode !== 'reverse' && order_mode !== 'random' && order_mode !== 'custom') return;

  const team: TeamConfig = { name, color, order_mode };
  if (Array.isArray(custom_order) && Array.from(custom_order).every(Number.isInteger)) {
    team.custom_order = [...custom_order];
  }
  return team;
}

function readSettings(value: unknown): HuntSettings {
  const settings: HuntSettings = {};
  if (!isRecord(value)) return settings;
  if (typeof value.hints_enabled === 'boolean') settings.hints_enabled = value.hints_enabled;
  if (typeof value.final_fixed === 'boolean') settings.final_fixed = value.final_fixed;
  for (const key of ['hint_penalty_seconds', 'wrong_penalty_seconds'] as const) {
    const penalty = value[key];
    if (typeof penalty === 'number' && Number.isInteger(penalty) && penalty >= 0 && penalty <= 86400) {
      settings[key] = penalty;
    }
  }
  if (Array.isArray(value.teams) && value.teams.length <= 20) {
    const teams = Array.from(value.teams, readTeam);
    if (teams.every((team) => team !== undefined)) settings.teams = teams;
  }
  return settings;
}

export function parseHuntImport(json: unknown, sanitize = sanitizeHtml): HuntExport {
  if (!isRecord(json) || json.format !== HUNT_FORMAT) {
    throw new Error(`Hunt format must be "${HUNT_FORMAT}"`);
  }
  if (!isRecord(json.hunt)) throw new Error('Hunt details must be an object');
  const title = readText(json.hunt.title, 'Hunt title', 120);
  if (!title.trim()) throw new Error('Hunt title must contain at least one character');
  const description = readText(json.hunt.description, 'Hunt description', 2000);
  if (!Array.isArray(json.puzzles) || json.puzzles.length < 1 || json.puzzles.length > 200) {
    throw new Error('Hunt must contain 1–200 puzzles');
  }

  const puzzles = Array.from(json.puzzles, (value: unknown, index) => {
    const label = `Puzzle ${index + 1}`;
    if (!isRecord(value)) throw new Error(`${label} must be an object`);
    const title = readText(value.title, `${label} title`, 200);
    const content = readText(value.content, `${label} content`, 20000);
    if (!Array.isArray(value.answers) || !value.answers.length) {
      throw new Error(`${label} needs at least one answer`);
    }
    const answers = Array.from(value.answers, (answer: unknown) => {
      const trimmed = typeof answer === 'string' ? answer.trim() : '';
      if (!trimmed || trimmed.length > 200) {
        throw new Error(`${label} answers must be non-empty strings of at most 200 characters`);
      }
      return trimmed;
    });
    const hint = value.hint === null ? null : readText(value.hint, `${label} hint`, 2000);
    const setup_notes = readText(value.setup_notes, `${label} setup notes`, 4000);
    const image_url = value.image_url;
    if (image_url !== null && !isHttpUrl(image_url)) {
      throw new Error(`${label} image URL must be null or an HTTP(S) URL`);
    }
    return { title, content: sanitize(content), answers: [...new Set(answers)], hint, setup_notes, image_url };
  });

  return { format: HUNT_FORMAT, hunt: { title, description, settings: readSettings(json.hunt.settings) }, puzzles };
}

export function downloadJson(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}
