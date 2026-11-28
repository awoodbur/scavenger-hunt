// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import example from '../../examples/lantern-trail.json';
import { exportHunt, parseHuntImport } from './huntIO';

const identity = (html: string) => html;

describe('hunt import and export', () => {
  it('round-trips the Lantern Trail and exports puzzles in position order', () => {
    const imported = parseHuntImport(example, identity);
    const rows = imported.puzzles.map((puzzle, index) => ({
      ...puzzle,
      id: String(index),
      hunt_id: 'lantern-trail',
      position: index,
      created_at: '2026-01-01',
      updated_at: '2026-01-01',
    })).reverse();

    expect(imported).toEqual(example);
    expect(parseHuntImport(JSON.parse(JSON.stringify(exportHunt(imported.hunt, rows))), identity)).toEqual(example);
    expect(exportHunt(imported.hunt, rows)).toEqual(example);
    expect(rows.map((row) => row.position)).toEqual([4, 3, 2, 1, 0]);
  });

  it('sanitizes content, trims and deduplicates codes, and drops invalid settings', () => {
    const sanitize = vi.fn(() => '<p>Clean clue</p>');
    const result = parseHuntImport({
      ...example,
      hunt: {
        ...example.hunt,
        settings: {
          hints_enabled: 'true',
          hint_penalty_seconds: 86401,
          wrong_penalty_seconds: 0,
          extra: true,
          teams: [{ ...example.hunt.settings.teams[0], custom_order: [0.5], extra: true }],
        },
      },
      puzzles: [{ ...example.puzzles[0], answers: [' Ember ', 'Ember', 'embers'] }],
    }, sanitize);

    expect(sanitize).toHaveBeenCalledWith(example.puzzles[0].content);
    expect(result.puzzles[0]).toMatchObject({ content: '<p>Clean clue</p>', answers: ['Ember', 'embers'] });
    expect(result.hunt.settings).toEqual({ wrong_penalty_seconds: 0, teams: [example.hunt.settings.teams[0]] });
  });

  it.each([
    [null, /hunt format/i],
    [{ ...example, format: 'scavenger-hunt/v2' }, /hunt format/i],
    [{ ...example, hunt: null }, /hunt details/i],
    [{ ...example, hunt: { ...example.hunt, title: '' } }, /hunt title/i],
    [{ ...example, hunt: { ...example.hunt, title: 'x'.repeat(121) } }, /hunt title/i],
    [{ ...example, hunt: { ...example.hunt, description: 'x'.repeat(2001) } }, /hunt description/i],
    [{ ...example, puzzles: [] }, /1–200 puzzles/],
    [{ ...example, puzzles: Array(201).fill(example.puzzles[0]) }, /1–200 puzzles/],
  ])('rejects invalid hunt metadata or puzzle count (%#)', (input, error) => {
    expect(() => parseHuntImport(input, identity)).toThrow(error);
  });

  it.each([
    [{ title: 'x'.repeat(201) }, /Puzzle 3 title/],
    [{ content: 12 }, /Puzzle 3 content/],
    [{ content: 'x'.repeat(20001) }, /Puzzle 3 content/],
    [{ answers: [] }, /Puzzle 3 needs at least one answer/],
    [{ answers: ['ok', ' '] }, /Puzzle 3 answers/],
    [{ answers: [42] }, /Puzzle 3 answers/],
    [{ answers: ['x'.repeat(201)] }, /Puzzle 3 answers/],
    [{ hint: 'x'.repeat(2001) }, /Puzzle 3 hint/],
    [{ setup_notes: 'x'.repeat(4001) }, /Puzzle 3 setup notes/],
    [{ image_url: 'javascript:alert(1)' }, /Puzzle 3 image URL/],
    [{ image_url: 'https://' }, /Puzzle 3 image URL/],
  ])('rejects invalid puzzle fields (%#)', (patch, error) => {
    const puzzles = [...example.puzzles.slice(0, 2), { ...example.puzzles[2], ...patch }];
    expect(() => parseHuntImport({ ...example, puzzles }, identity)).toThrow(error);
  });
});
