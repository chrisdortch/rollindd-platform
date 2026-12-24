import { NextRequest, NextResponse } from 'next/server';
import { requireAdminSecret } from '@/lib/admin-auth';
import { getSiteBySlugFromDatabase, isDatabaseConfigured, saveSiteWithTracks } from '@/lib/persistence';
import { sampleSite } from '@/lib/sample-data';
import { mergeSongs, parseSongList } from '@/lib/song-list';

function nothingSaved(problems: string[]) {
  return NextResponse.json(
    { status: 'needs_user_action', nextSteps: problems, riskNotes: ['Nothing was saved. The homepage is unchanged.'] },
    { status: 400 }
  );
}

export async function POST(request: NextRequest) {
  const authResponse = requireAdminSecret(request);
  if (authResponse) return authResponse;

  const body = await request.json().catch(() => ({}));
  const { songs, problems } = parseSongList(String(body?.songList || ''));
  if (problems.length) return nothingSaved(problems);
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { status: 'blocked', riskNotes: ["The site's database isn't connected, so nothing was saved."] },
      { status: 503 }
    );
  }

  try {
    const existing = await getSiteBySlugFromDatabase(sampleSite.slug);
    const merged = mergeSongs(existing ? existing.tracks : sampleSite.tracks, songs);
    if (merged.problems.length) return nothingSaved(merged.problems);

    // A site that isn't in the database yet needs all of its songs written once.
    const site = await saveSiteWithTracks(
      { ...(existing || sampleSite), tracks: merged.tracks },
      merged.removedIds,
      existing ? merged.changedIds : undefined
    );
    const silent = site.tracks.filter((track) => !track.mp3Url).map((track) => track.title);

    return NextResponse.json({
      status: 'completed',
      persistence: 'database',
      site,
      completed: [...merged.summary, `${site.tracks.length} songs on the site now.`],
      nextSteps: silent.length ? [`These have no MP3 yet, so they can't be played: ${silent.join(', ')}.`] : []
    });
  } catch (error) {
    console.error('RollinDD song list save failed.', error);
    return NextResponse.json(
      { status: 'failed', nextSteps: ["The database didn't answer, so some songs may not be saved. Press Save songs again; it won't add any twice."] },
      { status: 500 }
    );
  }
}
