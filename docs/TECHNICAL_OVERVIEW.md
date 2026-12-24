# RollinDD Technical Overview

RollinDD is a multi-tenant AI-assisted music website platform. Each website is powered by a unique Suno playlist, has its own domain, and uses its own generated visual theme based on the user’s theme description, uploaded images, and lyric analysis.

## Core architecture

- Next.js app on Vercel.
- GitHub as source control.
- One Vercel project powers many sites.
- Each custom domain maps to a site record.
- Each site stores its playlist URL, track metadata, lyrics, theme, and domain state.
- Neon/Vercel Postgres is the optional persistence layer.
- Cloudflare R2 or Vercel Blob is recommended for hosted images/media if needed.
- Google Drive can be used as an optional admin import/backup source, not the primary public CDN.

## Central Command

Central Command is the operator interface. The user types a command such as `ROLLINDD LAUNCH`, and the system parses it into technical actions.

Central Command currently performs these safe actions:

1. Check database and admin readiness through `/api/platform-status`.
2. Confirm no existing non-RollinDD projects are affected.
3. Create/update a site record.
4. Read the song list pasted under the command, on top of the songs already saved.
5. Analyze the full lyric corpus.
6. Generate a theme JSON object.
7. Build a lyric search index.
8. Save site, track, and command records when Postgres is configured and the schema is ready.
9. Prepare domain assignment and DNS instructions.
10. Stop for user approval before live domain moves, paid services, rights-sensitive downloads, or destructive changes.

## Song list

Songs come from a list the admin pastes (`lib/song-list.ts`, `POST /api/song-list`). The app does not read Suno pages: Suno's terms don't allow bots or scraping, and songs may only be copied through its own download button. Suno links are stored as links. MP3 links must be https, end in `.mp3` and may not be Suno addresses.

```
Song: Its title
Link: https://suno.com/song/<id>
MP3: https://your-site.com/song.mp3
Length: 1:37
Words:
The words, on as many lines as needed
```

A song matches a saved one by its Suno link, then by title. Matches are updated and others added. A song is removed only when it has a `Remove: yes` line. Words go last.

## Theme generation

Themes should be structured JSON, not random CSS edits. The theme is generated from:

- User description.
- Uploaded visual references.
- Full playlist lyric analysis.

Lyric analysis should extract:

- Mood.
- Visual motifs.
- Recurring words and symbols.
- Emotional arc.
- Color recommendations.
- Player treatment.
- Hero copy.
- SEO/social preview copy.

## Public site experience

- Cinematic hero.
- Fast lazy-loaded cover grid.
- Hidden artist names by default.
- Full-screen player.
- Lyrics over image/video.
- Exact lyric search inside that site only.
- Optional Download All MP3s button only when authorized and available.

## Admin experience

- Paste Suno playlist URL.
- Paste the song list and press Save songs.
- Describe theme and upload images.
- Approve generated theme.
- Assign domain.
- Launch safely.
- Apply the database schema when Postgres is connected.
- Use `ROLLINDD_ADMIN_SECRET` for production write actions.

## Safety rules

RollinDD must not modify Serenity Shores, Lakeside Essentials, Poolside Pulse, Lifeguards, or any other project. All work should occur only in the RollinDD repo/project unless explicitly approved.
