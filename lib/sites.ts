import { headers } from 'next/headers';
import { sampleSite, sampleTracks, sites } from './sample-data';
import { isPublicFileUrl } from './song-list';
import { getSiteByHostFromDatabase, getSiteBySlugFromDatabase, isDatabaseConfigured } from './persistence';

import type { Site } from './types';

function withAlbumAudio(site: Site): Site {
  if (site.slug !== sampleSite.slug) return site;
  return {
    ...site,
    tracks: site.tracks.map(track => {
      if (!sampleTracks.some(t => t.id === track.id)) return track;
      const audio = `/audio/${track.id}.mp3`;
      const ownCopy = Boolean(track.mp3Url && isPublicFileUrl(track.mp3Url));
      const oldVideo = `https://cdn1.suno.ai/${track.id}.mp4`;
      return {
        ...track,
        audioUrl: ownCopy ? track.mp3Url : audio,
        mp3Url: ownCopy ? track.mp3Url : audio,
        videoUrl: track.videoUrl === oldVideo ? undefined : track.videoUrl
      };
    })
  };
}

export async function getSiteBySlug(slug: string) {
  if (isDatabaseConfigured()) {
    try {
      const dbSite = await getSiteBySlugFromDatabase(slug);
      if (dbSite) return withAlbumAudio(dbSite);
    } catch (error) {
      console.warn('RollinDD database site lookup failed; using demo fallback.', error);
    }
  }

  return withAlbumAudio(sites.find((site) => site.slug === slug) || sampleSite);
}

export async function getSiteForCurrentHost() {
  const h = await headers();
  const host = h.get('host')?.split(':')[0] || '';
  if (host && isDatabaseConfigured()) {
    try {
      const dbSite = await getSiteByHostFromDatabase(host);
      if (dbSite) return withAlbumAudio(dbSite);
    } catch (error) {
      console.warn('RollinDD database host lookup failed; using demo fallback.', error);
    }
  }

  const match = sites.find((site) => site.primaryDomain === host || site.fallbackSubdomain === host || site.slug === host.split('.')[0]);
  return withAlbumAudio(match || sampleSite);
}
