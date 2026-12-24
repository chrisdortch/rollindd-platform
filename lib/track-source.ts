import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { leadsToPublicAddress } from './public-address';
import { sampleTracks } from './sample-data';
import { isPublicFileUrl } from './song-list';

/** Follows redirects by hand, so a saved link can't lead the server to a private address or to Suno. */
async function fetchFile(startUrl: string) {
  let url = startUrl;
  try {
    for (let hop = 0; hop < 5; hop += 1) {
      if (!isPublicFileUrl(url) || !(await leadsToPublicAddress(new URL(url).hostname))) break;
      const response = await fetch(url, { redirect: 'manual' });
      const next = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null;
      if (!next) return response;
      url = new URL(next, url).href;
    }
  } catch {
    // An unreachable host counts as a missing file, so the other songs still download.
  }
  return new Response(null, { status: 502 });
}

export async function trackSource(url: string) {
  if (!url.startsWith('/audio/')) return fetchFile(url);
  const track = sampleTracks.find(t => url === `/audio/${t.id}.mp3`);
  if (!track) return new Response(null, { status: 404 });
  try {
    const file = await readFile(join(process.cwd(), 'public', 'audio', `${track.id}.mp3`));
    return new Response(new Uint8Array(file), { headers: { 'Content-Type': 'audio/mpeg' } });
  } catch {
    return new Response(null, { status: 404 });
  }
}
