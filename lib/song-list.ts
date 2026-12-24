import { createHash } from 'node:crypto';
import type { Track } from './types';

/*
 * Songs are typed or pasted in by the admin. The app does not read Suno pages:
 * Suno's terms (User Conduct) don't allow bots or scraping. Suno links are kept only as links.
 */

export type SongEntry = {
  title: string;
  sunoId?: string;
  sunoUrl?: string;
  mp3Url?: string;
  durationSeconds?: number;
  words?: string;
  remove?: boolean;
};

const songLine = /^\s*song\s*:/i;
// These look like a misplaced field or a song that didn't start on its own "Song:" line.
const strayInWords = /^\s*(?:(?:link|mp3)\s*:\s*https?:|length\s*:\s*\d+:\d\d\s*$|remove\s*:\s*yes\s*$|[\W\d]+song\s*:)/i;

export function isSunoHost(hostname: string) {
  return /(^|\.)suno\.(com|ai)$/i.test(hostname);
}

const titleKey = (title: string) => title.normalize('NFKC').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"')
  .trim().toLowerCase().replace(/\s+/g, ' ');

function parseSunoSong(value: string) {
  try {
    const url = new URL(value);
    const id = url.pathname.match(/^\/song\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i)?.[1]?.toLowerCase();
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !/^(www\.)?suno\.com$/i.test(url.hostname) || !id) return undefined;
    return { sunoId: id, sunoUrl: `https://suno.com/song/${id}` };
  } catch {
    return undefined;
  }
}

/** True for an https address on a public website that isn't Suno's. */
export function isPublicFileUrl(value: string) {
  try {
    const url = new URL(value);
    const host = url.hostname.replace(/\.+$/, '');
    return url.protocol === 'https:' && !url.username && !url.password && !url.port
      && host.includes('.') && !/^[\d.]+$/.test(host) && !/\.(local|localhost|internal)$/i.test(host)
      && !isSunoHost(host);
  } catch {
    return false;
  }
}

function mp3Problem(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return 'must be a full https link';
  }
  if (isSunoHost(url.hostname.replace(/\.+$/, ''))) return "can't be a Suno address; download the song on Suno first and use your own copy";
  if (!isPublicFileUrl(value)) return 'must be an https link on a public website';
  if (!/\.mp3$/i.test(url.pathname) || url.searchParams.get('dl') === '0') return 'must lead straight to the file, ending in .mp3';
  return undefined;
}

function parseLength(value: string) {
  const parts = value.trim().match(/^(\d{1,3}):([0-5]\d)$/);
  return parts ? Number(parts[1]) * 60 + Number(parts[2]) || undefined : undefined;
}

/** The part of a Central Command text above the first "Song:" line. */
export function withoutSongs(text: string) {
  const lines = text.split(/\r?\n/);
  const first = lines.findIndex((line) => songLine.test(line));
  return first < 0 ? text : lines.slice(0, first).join('\n');
}

/** allowHeader: a Central Command text has its own lines above the songs. */
export function parseSongList(text: string, { allowHeader = false } = {}) {
  const songs: SongEntry[] = [];
  const problems: string[] = [];
  let song: SongEntry | undefined;
  let words: string[] | undefined;
  let hasWords = false;

  const finish = () => {
    if (song && words) {
      const joined = words.join('\n').trim();
      if (joined) song.words = joined;
    }
    words = undefined;
  };

  for (const line of text.split(/\r?\n/)) {
    if (songLine.test(line)) {
      finish();
      const title = line.slice(line.indexOf(':') + 1).trim();
      song = { title };
      if (title) songs.push(song);
      else problems.push('A "Song:" line has no title.');
      continue;
    }
    if (!song) {
      if (line.trim() && !allowHeader) problems.push(`"${line.trim().slice(0, 60)}" comes before the first "Song:" line.`);
      continue;
    }
    if (words) {
      if (strayInWords.test(line)) problems.push(`${song.title}: "${line.trim().slice(0, 60)}" is among the words. Words go last, and every song starts with "Song:".`);
      words.push(line);
      continue;
    }

    const field = line.match(/^\s*(link|mp3|length|remove|words)\s*:\s*(.*)$/i);
    const name = field?.[1].toLowerCase();
    const value = field?.[2].trim() || '';
    if (name === 'words') {
      words = value ? [value] : [];
      hasWords = true;
    }
    else if (name === 'link' && value) {
      const link = parseSunoSong(value);
      if (link) Object.assign(song, link);
      else problems.push(`${song.title}: the link should look like https://suno.com/song/ and the song's id.`);
    } else if (name === 'mp3' && value) {
      const problem = mp3Problem(value);
      if (problem) problems.push(`${song.title}: the MP3 link ${problem}.`);
      else song.mp3Url = value;
    } else if (name === 'length' && value) {
      song.durationSeconds = parseLength(value);
      if (song.durationSeconds === undefined) problems.push(`${song.title}: write the length like 1:37.`);
    } else if (name === 'remove' && value) {
      // Otherwise a "Song:" line inside someone's words could take a real song off the site.
      if (hasWords) problems.push(`${song.title}: put the songs to take off first, above any words.`);
      else if (/^yes$/i.test(value)) song.remove = true;
      else problems.push(`${song.title}: to take it off the site, write "Remove: yes".`);
    } else if (!name && line.trim()) {
      problems.push(`${song.title}: "${line.trim().slice(0, 60)}" isn't a Link, MP3, Length or Words line.`);
    }
  }
  finish();
  for (const [index, entry] of songs.entries()) {
    const earlier = songs.slice(0, index);
    if (earlier.some((other) => titleKey(other.title) === titleKey(entry.title))) problems.push(`${entry.title} is in the list twice.`);
    else if (entry.sunoId && earlier.some((other) => other.sunoId === entry.sunoId)) problems.push(`${entry.title} has the same Suno link as another song in the list.`);
  }
  if (!songs.length && !problems.length) problems.push('No songs found. Start each one with a line like "Song: its title".');
  return { songs, problems };
}

/** The same title always gives the same id and different titles never share one, so two saves at once can't mix up songs. */
function newId(title: string, taken: Set<string>) {
  const key = titleKey(title);
  const mark = createHash('sha256').update(key).digest('hex').slice(0, 32);
  const base = `${key.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'song'}-${mark}`;
  let id = base;
  for (let n = 2; taken.has(id); n += 1) id = `${base}-${n}`;
  return id;
}

/**
 * Adds new songs, updates matching ones and removes only those marked "Remove: yes".
 * Songs that aren't in the list stay as they are. changedIds are the only songs that need saving.
 */
export function mergeSongs(current: Track[], songs: SongEntry[]) {
  let tracks = current.map((track) => ({ ...track }));
  const removedIds: string[] = [];
  const changedIds: string[] = [];
  const notes: string[] = [];
  const problems: string[] = [];
  let added = 0;
  let updated = 0;

  for (const song of songs) {
    const sameTitle = tracks.filter((track) => titleKey(track.title) === titleKey(song.title));
    const byLink = song.sunoId ? tracks.filter((track) => track.id === song.sunoId || track.sourceUrl === song.sunoUrl) : [];
    // A title only matches when the link doesn't point to another song.
    const matches = byLink.length ? byLink : sameTitle.filter((track) => !song.sunoUrl || !track.sourceUrl);
    const match = matches[0];

    if (matches.length > 1) {
      problems.push(byLink.length
        ? `The link for "${song.title}" belongs to more than one song on the site, so nothing shows which one you mean.`
        : `More than one song on the site is called "${song.title}". Add its Link line, so the right one changes.`);
      continue;
    }
    if (match && changedIds.includes(match.id)) {
      problems.push(`"${song.title}" and another song in the list both point to "${match.title}".`);
      continue;
    }

    if (song.remove) {
      if (match && titleKey(match.title) === titleKey(song.title)) {
        tracks = tracks.filter((track) => track !== match);
        removedIds.push(match.id);
        notes.push(`Removed "${match.title}".`);
      } else {
        problems.push(`"${song.title}" isn't on the site under that title, so it can't be removed.`);
      }
      continue;
    }

    if (match) {
      // Renaming a song to a title that another song has is almost always a wrong link.
      if (!sameTitle.includes(match) && sameTitle.length) {
        problems.push(`The link for "${song.title}" belongs to "${match.title}", and another song is already called "${song.title}". Check the title and the link.`);
        continue;
      }
      if (match.title !== song.title) notes.push(`"${match.title}" is now called "${song.title}".`);
      match.title = song.title;
      if (song.words) match.lyrics = song.words;
      if (song.sunoUrl) match.sourceUrl = song.sunoUrl;
      if (song.durationSeconds) match.durationSeconds = song.durationSeconds;
      if (song.mp3Url) Object.assign(match, { audioUrl: song.mp3Url, mp3Url: song.mp3Url, downloadable: true });
      match.mediaStatus = !match.audioUrl && !match.videoUrl ? 'missing_audio' : match.lyrics ? 'complete' : 'missing_lyrics';
      changedIds.push(match.id);
      updated += 1;
      continue;
    }

    if (song.sunoId && removedIds.includes(song.sunoId)) {
      problems.push(`"${song.title}" has the link of a song this list removes. Remove that song first, save, then add this one.`);
      continue;
    }
    // Ids of removed songs stay taken, or saving would delete the new song along with the old one.
    const id = song.sunoId || newId(song.title, new Set([...current, ...tracks].map((track) => track.id)));
    tracks.push({
      id,
      title: song.title,
      coverImageUrl: '',
      audioUrl: song.mp3Url,
      mp3Url: song.mp3Url,
      durationSeconds: song.durationSeconds,
      lyrics: song.words || '',
      sortOrder: Math.max(0, ...tracks.map((track) => track.sortOrder)) + 1,
      downloadable: Boolean(song.mp3Url),
      sourceUrl: song.sunoUrl,
      mediaStatus: !song.mp3Url ? 'missing_audio' : song.words ? 'complete' : 'missing_lyrics'
    });
    changedIds.push(id);
    if (sameTitle.length) notes.push(`There is now more than one song called "${song.title}", because the links differ.`);
    added += 1;
  }

  const summary = [`${added} added, ${updated} updated, ${removedIds.length} removed.`, ...notes];
  return { tracks, removedIds, changedIds, added, updated, problems, summary };
}
