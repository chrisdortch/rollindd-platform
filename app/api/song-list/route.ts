import { NextRequest, NextResponse } from 'next/server';
import { requireAdminSecret } from '@/lib/admin-auth';
import { getSiteBySlugFromDatabase, isDatabaseConfigured, saveSiteWithTracks } from '@/lib/persistence';
import { sampleSite } from '@/lib/sample-data';
import { mergeSongs, parseSongList } from '@/lib/song-list';

export async function POST(request: NextRequest) {
  const authResponse = requireAdminSecret(request);
  if (authResponse) return authResponse;

  const body = await request.json().catch(() => ({}));
  const { songs, problems } = parseSongList(String(body?.songList || ''));
  if (problems.length) {
    return NextResponse.json(
      { status: 'needs_user_action', nextSteps: problems, riskNotes: ['Nothing was saved. The homepage is unchanged.'] },
      { status: 400 }
    );
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { status: 'blocked', riskNotes: ["The site's database isn't connected, so nothing was saved."] },
      { status: 503 }
    );
  }

  const existing = await getSiteBySlugFromDatabase(sampleSite.slug);
  const { tracks, added, updated } = mergeSongs(existing ? existing.tracks : sampleSite.tracks, songs);
  const site = await saveSiteWithTracks({ ...(existing || sampleSite), tracks });
  const silent = tracks.filter((track) => !track.audioUrl).map((track) => track.title);

  return NextResponse.json({
    status: 'completed',
    persistence: 'database',
    site,
    completed: [`${added} added, ${updated} updated. ${tracks.length} songs in all, none removed.`],
    nextSteps: silent.length ? [`These have no MP3 yet, so they can't be played: ${silent.join(', ')}.`] : []
  });
}
