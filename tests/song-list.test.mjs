import test from 'node:test';
import assert from 'node:assert/strict';
import { isPublicAddress, publicLookup } from '../lib/public-address.ts';
import { mergeSongs, parseSongList, withoutSongs } from '../lib/song-list.ts';

const A = '5ee44892-74e9-4df9-af0f-84423051331c';
const B = 'cb86e402-309b-4738-b93a-6fe28ca32209';
const current = [
  { id: A, title: 'I. The Essence', coverImageUrl: 'a.jpg', audioUrl: '/audio/a.mp3', mp3Url: '/audio/a.mp3', lyrics: 'old', sortOrder: 1, sourceUrl: `https://suno.com/song/${A}` },
  { id: 'two', title: 'Two', coverImageUrl: 'b.jpg', lyrics: '', sortOrder: 5 }
];

test('reads every field, and words can hold colons and blank lines', () => {
  const { songs, problems } = parseSongList(`Song: Sample\r\nLink: https://suno.com/song/${B}?sh=abc\r\nMP3: https://files.example.com/s.mp3\r\nLength: 6:11\r\nWords:\r\nOne: two\r\n\r\nLink: is a word here\r\nSong: Next`);
  assert.deepEqual(problems, []);
  assert.deepEqual(songs, [
    { title: 'Sample', sunoId: B, sunoUrl: `https://suno.com/song/${B}`, mp3Url: 'https://files.example.com/s.mp3', durationSeconds: 371, words: 'One: two\n\nLink: is a word here' },
    { title: 'Next' }
  ]);
});

test('says what is wrong instead of saving part of it', () => {
  for (const bad of ['', 'Song:', 'Song: X\nLink: https://suno.com/playlist/1', `Song: X\nLink: https://suno.com.evil.com/song/${B}`, `Song: X\nLink: https://:pw@suno.com/song/${B}`, 'Song: X\nLength: 97', 'Song: X\nstray line', 'Title: X\nSong: Y', 'Song: X\nWords:\nla\nMP3: https://a.com/x.mp3', 'Song: X\nWords:\nla\n2. Song: Y', 'Song: X\nSong: x', `Song: X\nLink: https://suno.com/song/${B}\nSong: Y\nLink: https://suno.com/song/${B}`, 'Song: X\nRemove: maybe']) {
    assert.ok(parseSongList(bad).problems.length, bad);
  }
});

test('refuses Suno audio, private addresses and non-https MP3 links', () => {
  for (const url of ['https://cdn1.suno.ai/a.mp3', 'https://suno.com/a.mp3', 'http://x.com/a.mp3', 'https://127.0.0.1/a.mp3', 'https://localhost/a.mp3', 'https://db.internal/a.mp3', 'https://localhost./a.mp3', 'https://cdn1.suno.ai./a.mp3', 'https://drive.google.com/file/d/1/view', 'https://www.dropbox.com/a.mp3?dl=0', 'https://[::1]/a.mp3', 'https://u:p@x.com/a.mp3', 'javascript:alert(1)']) {
    const { songs, problems } = parseSongList(`Song: X\nMP3: ${url}`);
    assert.equal(problems.length, 1, url);
    assert.equal(songs[0].mp3Url, undefined);
  }
});

test('adds new songs, updates matches and removes nothing', () => {
  const { songs } = parseSongList(`Song: Renamed\nLink: https://suno.com/song/${A}\nSong: TWO\nWords: hi\nSong: Sample\nLink: https://suno.com/song/${B}`);
  const before = structuredClone(current);
  const { tracks, added, updated, summary } = mergeSongs(current, songs);
  assert.deepEqual([added, updated, tracks.length], [1, 2, 3]);
  assert.match(summary.join(), /I\. The Essence.* is now called .*Renamed/);
  assert.deepEqual(current, before);
  assert.equal(tracks[0].title, 'Renamed');
  assert.equal(tracks[0].audioUrl, '/audio/a.mp3');
  assert.equal(tracks[0].lyrics, 'old');
  assert.equal(tracks[1].lyrics, 'hi');
  assert.deepEqual([tracks[2].id, tracks[2].sortOrder, tracks[2].mediaStatus], [B, 6, 'missing_audio']);
});

test('the same title with another Suno link is a different song, and ids never repeat', () => {
  const { songs } = parseSongList(`Song: I. The Essence\nLink: https://suno.com/song/${B}\nSong: Two!\nSong: Two?`);
  const { tracks } = mergeSongs(current, songs);
  assert.equal(tracks.length, 5);
  assert.equal(new Set(tracks.map((t) => t.id)).size, 5);
});

test('saving the same list twice changes nothing more', () => {
  const { songs } = parseSongList(`Song: Sample\nLink: https://suno.com/song/${B}\nSong: Brand new`);
  const once = mergeSongs(current, songs).tracks;
  assert.deepEqual(mergeSongs(once, songs).tracks, once);
});

test('a command keeps its own fields apart from the songs under it', () => {
  assert.equal(withoutSongs('ROLLINDD UPDATE\nTheme: gold\nSong: X\nWords:\nDomain: evil.com'), 'ROLLINDD UPDATE\nTheme: gold');
});

test('removes only what is marked, and only under its own title', () => {
  const gone = mergeSongs(current, parseSongList('Song: Two\nRemove: yes').songs);
  assert.deepEqual([gone.removedIds, gone.tracks.map((t) => t.id), gone.problems], [['two'], [A], []]);
  const wrong = mergeSongs(current, parseSongList(`Song: Other\nLink: https://suno.com/song/${A}\nRemove: yes`).songs);
  assert.deepEqual([wrong.removedIds, wrong.tracks.length, wrong.problems.length], [[], 2, 1]);
});

test('curly quotes and a link added later do not make a second copy', () => {
  let tracks = mergeSongs([], parseSongList("Song: Don't Stop").songs).tracks;
  tracks = mergeSongs(tracks, parseSongList(`Song: Don\u2019t Stop\nLink: https://suno.com/song/${B}`).songs).tracks;
  tracks = mergeSongs(tracks, parseSongList(`Song: New name\nLink: https://suno.com/song/${B}`).songs).tracks;
  assert.deepEqual(tracks.map((t) => t.title), ['New name']);
});

test('a new song never takes the id of one removed in the same list', () => {
  const site = [{ id: 'old-song', title: 'Old Song', coverImageUrl: '', lyrics: '', sortOrder: 1 }];
  const merged = mergeSongs(site, parseSongList('Song: Old Song\nRemove: yes\nSong: Old-Song\nWords:\nnew').songs);
  assert.deepEqual(merged.problems, []);
  assert.deepEqual(merged.removedIds, ['old-song']);
  assert.ok(!merged.removedIds.includes(merged.tracks[0].id));
  const linked = [{ id: B, title: 'Linked', coverImageUrl: '', lyrics: '', sortOrder: 1 }];
  assert.equal(mergeSongs(linked, parseSongList(`Song: Linked\nRemove: yes\nSong: Fresh\nLink: https://suno.com/song/${B}`).songs).problems.length, 1);
});

test('stops when it is unclear which song is meant', () => {
  const site = [
    { id: 'h1', title: 'Home', coverImageUrl: '', lyrics: 'one', sortOrder: 1 },
    { id: 'h2', title: 'Home', coverImageUrl: '', lyrics: 'two', sortOrder: 2 },
    { id: A, title: 'North', coverImageUrl: '', lyrics: 'n', sortOrder: 3 },
    { id: B, title: 'South', coverImageUrl: '', lyrics: 's', sortOrder: 4 }
  ];
  for (const list of ['Song: Home\nRemove: yes', 'Song: Home\nWords:\nnew', `Song: North\nLink: https://suno.com/song/${B}\nWords:\nnew`, `Song: South\nWords:\nx\nSong: Moved\nLink: https://suno.com/song/${B}`]) {
    const merged = mergeSongs(site, parseSongList(list).songs);
    assert.equal(merged.problems.length, 1, list);
  }
});

test('only the songs in the list are marked for saving', () => {
  const merged = mergeSongs(current, parseSongList('Song: Two\nWords:\nla\nSong: Three').songs);
  assert.equal(merged.changedIds.length, 2);
  assert.equal(merged.changedIds[0], 'two');
  assert.match(merged.changedIds[1], /^three-[0-9a-f]{32}$/);
});

test('words can never take a song off, and a length of nothing is refused', () => {
  assert.equal(parseSongList('Song: Home\nWords:\nI sing\nSong: Goodbye\nRemove: yes').problems.length, 1);
  assert.equal(parseSongList('Song: Home\nWords:\nSong: Goodbye\nRemove: yes').problems.length, 1);
  assert.deepEqual(parseSongList('Song: Goodbye\nRemove: yes\nSong: Home\nWords:\nla').problems, []);
  assert.equal(parseSongList('Song: Home\nLength: 0:00').problems.length, 1);
});

test('private addresses are told apart from public ones', () => {
  for (const address of ['127.0.0.1', '10.1.2.3', '169.254.169.254', '172.20.0.1', '192.168.1.1', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:0:1::', '2001:db8::1', '192.0.2.1', '203.0.113.9']) assert.equal(isPublicAddress(address), false, address);
  for (const address of ['8.8.8.8', '172.32.0.1', '2606:4700::1111', '2001:4860:4860::8888']) assert.equal(isPublicAddress(address), true, address);
});

test('near-same titles saved at the same time get different ids, and the same title gets the same one', () => {
  const id = (title) => mergeSongs(current, parseSongList(`Song: ${title}`).songs).tracks.at(-1).id;
  assert.notEqual(id('New Song'), id('New-Song'));
  assert.notEqual(id("new!??-_???song"), id("new?-._!..?song"));
  assert.equal(id('New Song'), id('new  song'));
});

test('of two songs with one title, the link picks the right one', () => {
  const site = [
    { id: 'h1', title: 'Home', coverImageUrl: '', lyrics: 'one', sortOrder: 1, sourceUrl: `https://suno.com/song/${A}` },
    { id: 'h2', title: 'Home', coverImageUrl: '', lyrics: 'two', sortOrder: 2, sourceUrl: `https://suno.com/song/${B}` }
  ];
  const merged = mergeSongs(site, parseSongList(`Song: Home\nLink: https://suno.com/song/${B}\nWords:\nnew`).songs);
  assert.deepEqual([merged.problems, merged.changedIds, merged.tracks[0].lyrics], [[], ['h2'], 'one']);
});

test('a name that leads to a private address is refused when connecting', async () => {
  const error = await new Promise((done) => publicLookup('localhost', { all: true }, done));
  assert.match(String(error), /not public/);
});
