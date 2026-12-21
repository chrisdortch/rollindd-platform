import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sampleTracks } from './sample-data';

export async function trackSource(url: string) {
  if (!url.startsWith('/audio/')) return fetch(url);
  const track = sampleTracks.find(t => url === `/audio/${t.id}.mp3`);
  if (!track) return new Response(null, { status: 404 });
  try {
    const file = await readFile(join(process.cwd(), 'public', 'audio', `${track.id}.mp3`));
    return new Response(new Uint8Array(file), { headers: { 'Content-Type': 'audio/mpeg' } });
  } catch {
    return new Response(null, { status: 404 });
  }
}
