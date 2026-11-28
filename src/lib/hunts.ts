import { supabase } from './supabase';
import { exportHunt } from './huntIO';
import type { Hunt, HuntExport, Puzzle } from './types';

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

export async function loadHunt(id: string): Promise<{ hunt: Hunt; puzzles: Puzzle[] }> {
  const [h, p] = await Promise.all([
    supabase.from('hunts').select('*').eq('id', id).single(),
    supabase.from('puzzles').select('*').eq('hunt_id', id).order('position').order('created_at'),
  ]);
  return { hunt: check(h) as Hunt, puzzles: (check(p) ?? []) as Puzzle[] };
}

/** Create a hunt (plus puzzles) from export data. Used by import and duplicate. */
export async function createHuntFrom(data: HuntExport): Promise<string> {
  const hunt = check(
    await supabase
      .from('hunts')
      .insert({ title: data.hunt.title, description: data.hunt.description, settings: data.hunt.settings })
      .select('id')
      .single(),
  ) as { id: string };
  if (data.puzzles.length) {
    const rows = data.puzzles.map((p, i) => ({ ...p, hunt_id: hunt.id, position: i }));
    const res = await supabase.from('puzzles').insert(rows);
    if (res.error) {
      await supabase.from('hunts').delete().eq('id', hunt.id);
      throw new Error(res.error.message);
    }
  }
  return hunt.id;
}

export async function duplicateHunt(id: string): Promise<string> {
  const { hunt, puzzles } = await loadHunt(id);
  const data = exportHunt(hunt, puzzles);
  data.hunt.title = `${hunt.title} (copy)`.slice(0, 120);
  return createHuntFrom(data);
}

export async function exportHuntById(id: string): Promise<HuntExport> {
  const { hunt, puzzles } = await loadHunt(id);
  return exportHunt(hunt, puzzles);
}

export async function uploadPuzzleImage(file: File): Promise<string> {
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) throw new Error('Sign in again to upload images.');
  if (file.size > 5 * 1024 * 1024) throw new Error('Images must be 5 MB or smaller.');
  const ext = (file.name.split('.').pop() ?? 'png').toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';
  const path = `${u.user.id}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from('puzzle-images').upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw new Error(error.message);
  return supabase.storage.from('puzzle-images').getPublicUrl(path).data.publicUrl;
}
