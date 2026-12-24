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
};

const songLine = /^\s*song\s*:/i;

export function isSunoHost(hostname: string) {
  return /(^|\.)suno\.(com|ai)$/i.test(hostname);
}

function parseSunoSong(value: string) {
  try {
    const url = new URL(value);
    const id = url.pathname.match(/^\/song\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i)?.[1]?.toLowerCase();
    if (url.protocol !== 'https:' || !/^(www\.)?suno\.com$/i.test(url.hostname) || !id) return undefined;
    return { sunoId: id, sunoUrl: `https://suno.com/song/${id}` };
  } catch {
    return undefined;
  }
}

function mp3Problem(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return 'must be a plain https link';
    if (isSunoHost(url.hostname)) return "can't be a Suno address; download the song on Suno first and use your own copy";
    if (!url.hostname.includes('.') || /^[\d.]+$/.test(url.hostname) || /\.(local|localhost|internal)$/i.test(url.hostname)) return 'must be on a public website';
    return undefined;
  } catch {
    return 'must be a full https link';
  }
}

function parseLength(value: string) {
  const parts = value.trim().match(/^(\d{1,3}):([0-5]\d)$/);
  return parts ? Number(parts[1]) * 60 + Number(parts[2]) : undefined;
}

/** The part of a Central Command text above the first "Song:" line. */
export function withoutSongs(text: string) {
  const lines = text.split(/\r?\n/);
  const first = lines.findIndex((line) => songLine.test(line));
  return first < 0 ? text : lines.slice(0, first).join('\n');
}

export function parseSongList(text: string) {
  const songs: SongEntry[] = [];
  const problems: string[] = [];
  let song: SongEntry | undefined;
  let words: string[] | undefined;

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
    if (!song) continue;
    if (words) {
      words.push(line);
      continue;
    }

    const field = line.match(/^\s*(link|mp3|length|words)\s*:\s*(.*)$/i);
    const name = field?.[1].toLowerCase();
    const value = field?.[2].trim() || '';
    if (name === 'words') words = value ? [value] : [];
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
    } else if (!name && line.trim()) {
      problems.push(`${song.title}: "${line.trim().slice(0, 60)}" isn't a Link, MP3, Length or Words line.`);
    }
  }
  finish();
  if (!songs.length && !problems.length) problems.push('No songs found. Start each one with a line like "Song: its title".');
  return { songs, problems };
}

const titleKey = (title: string) => title.trim().toLowerCase().replace(/\s+/g, ' ');

function newId(title: string, taken: Set<string>) {
  const base = titleKey(title).replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'song';
  let id = base;
  for (let n = 2; taken.has(id); n += 1) id = `${base}-${n}`;
  return id;
}

/** Adds new songs and updates matching ones. Songs that aren't in the list stay as they are. */
export function mergeSongs(current: Track[], songs: SongEntry[]) {
  const tracks = current.map((track) => ({ ...track }));
  let added = 0;
  let updated = 0;

  for (const song of songs) {
    // A title only matches when the link doesn't point to another song.
    const match = tracks.find((track) => song.sunoId && track.id === song.sunoId)
      || tracks.find((track) => titleKey(track.title) === titleKey(song.title)
        && (!song.sunoUrl || !track.sourceUrl || track.sourceUrl === song.sunoUrl));

    if (match) {
      match.title = song.title;
      if (song.words) match.lyrics = song.words;
      if (song.sunoUrl) match.sourceUrl = song.sunoUrl;
      if (song.durationSeconds) match.durationSeconds = song.durationSeconds;
      if (song.mp3Url) Object.assign(match, { audioUrl: song.mp3Url, mp3Url: song.mp3Url, downloadable: true });
      match.mediaStatus = !match.audioUrl && !match.videoUrl ? 'missing_audio' : match.lyrics ? 'complete' : 'missing_lyrics';
      updated += 1;
      continue;
    }

    tracks.push({
      id: song.sunoId || newId(song.title, new Set(tracks.map((track) => track.id))),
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
    added += 1;
  }

  return { tracks, added, updated };
}
