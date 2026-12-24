import type { CentralCommandResult, Site } from './types';
import { sampleSite } from './sample-data';
import { isSunoHost, mergeSongs, parseSongList, withoutSongs } from './song-list';
import { analyzeLyrics, generateThemeFromLyrics } from './theme';
import { getSiteBySlugFromDatabase, isDatabaseConfigured, recordCommandRun, saveSiteWithTracks } from './persistence';

function slugify(value: string) {
  const slug = value
    .toLowerCase()
    .replace(/https?:\/\//g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);

  return slug || sampleSite.slug;
}

function valueFor(raw: string, label: string) {
  const lower = label.toLowerCase();
  const lines = raw.split(/\r?\n/);

  for (const line of lines) {
    const idx = line.indexOf(':');
    if (idx < 0) continue;

    const key = line.slice(0, idx).trim().toLowerCase();
    if (key === lower) {
      return line.slice(idx + 1).trim();
    }
  }

  return '';
}

export function parseCentralCommand(text: string) {
  const raw = withoutSongs(text);
  const lines = raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const commandLine = (lines[0] || '').toUpperCase();

  return {
    action: commandLine.includes('UPDATE')
      ? 'update'
      : commandLine.includes('DOMAIN')
        ? 'domain'
        : commandLine.includes('REFRESH')
          ? 'refresh'
          : commandLine.includes('VERIFY')
            ? 'verify_domain'
            : commandLine.includes('PROMOTE')
              ? 'promote_live'
              : 'launch',
    values: {
      site_name: valueFor(raw, 'Site name'),
      site: valueFor(raw, 'Site'),
      theme: valueFor(raw, 'Theme'),
      theme_instruction: valueFor(raw, 'Theme instruction'),
      suno_playlist: valueFor(raw, 'Suno playlist'),
      new_suno_playlist: valueFor(raw, 'New Suno playlist'),
      playlist: valueFor(raw, 'Playlist'),
      domain: valueFor(raw, 'Domain')
    }
  };
}

function isSunoPage(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.port && !url.username && !url.password && isSunoHost(url.hostname);
  } catch {
    return false;
  }
}

export async function runCentralCommand(raw: string): Promise<CentralCommandResult> {
  const parsed = parseCentralCommand(raw);
  const values = parsed.values as Record<string, string>;
  const databaseConfigured = isDatabaseConfigured();

  const themePrompt = values.theme_instruction || values.theme || '';
  const playlistUrl = values.new_suno_playlist || values.suno_playlist || values.playlist || '';
  const domain = values.domain || '';
  const siteTitle = values.site_name || values.site || sampleSite.title;
  const slug = slugify(siteTitle || domain || sampleSite.slug);
  const { songs, problems } = /^\s*song\s*:/im.test(raw) ? parseSongList(raw, { allowHeader: true }) : { songs: [], problems: [] };
  let existing: Site | undefined;
  if (databaseConfigured) {
    try {
      existing = await getSiteBySlugFromDatabase(slug);
    } catch {
      // Saving without the current songs would drop them, so stop here.
      problems.push("The saved songs couldn't be read. Press Recheck: if it says schema pending, press Apply Schema, then try again.");
    }
  }
  const base = existing || (slug === sampleSite.slug ? sampleSite : undefined);
  const merged = mergeSongs(base?.tracks || [], songs);
  const { tracks } = merged;
  problems.push(...merged.problems);
  if (playlistUrl && !isSunoPage(playlistUrl)) problems.push('The Suno playlist line needs a link that starts with https://suno.com/.');
  if (domain && !/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(domain)) problems.push('The Domain line needs only a name like rollindd.com.');
  if (existing && !songs.length && !themePrompt && !domain && (!playlistUrl || playlistUrl === existing.sunoPlaylistUrl) && siteTitle === existing.title) {
    problems.push('This command changes nothing. Add songs, a Theme line, a Domain line or a new Suno playlist link.');
  }

  if (problems.length || !tracks.length) {
    return {
      status: 'needs_user_action',
      persistence: 'demo-fallback',
      parsed,
      completed: ['Parsed Central Command.'],
      nextSteps: problems.length ? problems : ['Add at least one song under the command, starting with a line like "Song: its title".'],
      riskNotes: ['Nothing was saved, so the homepage is unchanged.']
    };
  }

  // The site's look stays as it is unless the command asks for a theme.
  const theme = existing && !themePrompt ? existing.theme : generateThemeFromLyrics(tracks, themePrompt);
  const analysis = analyzeLyrics(tracks, themePrompt);

  const site: Site = {
    ...sampleSite,
    id: `preview-${slug}`,
    status: 'preview' as const,
    ...existing,
    slug,
    title: siteTitle,
    sunoPlaylistUrl: playlistUrl || existing?.sunoPlaylistUrl || (slug === sampleSite.slug ? sampleSite.sunoPlaylistUrl : undefined),
    primaryDomain: domain || existing?.primaryDomain,
    fallbackSubdomain: existing?.fallbackSubdomain || `${slug}.rollindd.com`,
    theme,
    tagline: existing && !themePrompt ? existing.tagline : theme.hero.subheadline,
    tracks
  };

  const completed = [
    'Parsed Central Command.',
    ...merged.summary,
    existing && !themePrompt ? 'Kept the current theme.' : 'Replaced the theme, from the words and the Theme line.',
    `Built lyric search input from ${tracks.length} tracks.`,
    `Prepared site configuration in ${site.status} mode.`,
    'Confirmed artist names are hidden by default.'
  ];

  const nextSteps = [
    `Open /sites/${slug} to review this site route.`,
    'Use /admin to run another Central Command update.',
    domain
      ? `When ready, assign ${domain} in Vercel and follow DNS verification.`
      : 'Choose the first custom domain when you are ready.'
  ];

  const riskNotes = [
    "The app doesn't read Suno pages, because Suno's terms don't allow it. Songs come from the list you paste.",
    'Download All MP3s should remain capability-checked until rights and file availability are confirmed.',
    'This command does not touch any non-RollinDD Vercel project or GitHub repository.',
    'No DNS, domain assignment, purchases, or downloadable media hosting actions were performed.'
  ];
  let persistence: CentralCommandResult['persistence'] = 'demo-fallback';
  let resultSite = site;
  let status: CentralCommandResult['status'] = 'needs_user_action';

  if (databaseConfigured) {
    try {
      resultSite = await saveSiteWithTracks(site, merged.removedIds, existing ? merged.changedIds : undefined);
      persistence = 'database';
      status = 'completed';
      completed.push('Saved site and track records to Postgres.');
      nextSteps.push(`Review the persisted site at /sites/${resultSite.slug}.`);
      if (domain) {
        riskNotes.push(`Stored ${domain} as the desired primary domain only; Vercel domain assignment still requires approval.`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown database error.';
      riskNotes.push(`Database persistence was skipped after an error: ${message}`);
      nextSteps.push('Confirm POSTGRES_URL is valid and sql/schema.sql has been applied.');
    }
  } else {
    completed.push('Skipped database writes because POSTGRES_URL is not configured.');
    nextSteps.push('Connect Postgres and apply sql/schema.sql when you are ready for persistent multi-site storage.');
  }

  if (databaseConfigured) {
    try {
      await recordCommandRun({
        commandType: parsed.action,
        rawCommandText: raw,
        parsed: { ...parsed, lyricAnalysis: analysis },
        status,
        siteId: persistence === 'database' ? resultSite.id : undefined,
        riskNotes,
        nextSteps
      });
      if (persistence === 'database') completed.push('Recorded Central Command history.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown command history error.';
      riskNotes.push(`Command history was not saved: ${message}`);
    }
  }

  return {
    status,
    persistence,
    parsed: { ...parsed, lyricAnalysis: analysis },
    completed,
    nextSteps,
    riskNotes,
    site: resultSite
  };
}
