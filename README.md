# Syllabuddy

**Every course you take, turned into notes, an exam podcast and one tidy folder.**

Syllabuddy connects to your university platform (today: **coach.tetr.com**) with *your own* login,
collects everything from each course (session descriptions, lecture transcripts, lecture notes,
summaries, glossaries, flashcards, slides and links to readings and recordings) and packs it into one
`Syllabuddy-<COURSE>.zip` per course, organized by week.

Drop the files into **NotebookLM** and you get, in two minutes:
- a **master note** for the course (core concepts, explanations, the professor's examples)
- an **exam podcast** (NotebookLM Audio Overview)
- a searchable **course repository** you can ask questions about

> Built in one day at New York Hacks (Dec 11, 2026). Theme: *Built for Students*.

## How it works

```
coach.tetr.com  ──(your session token)──▶  Syllabuddy CLI  ──▶  Syllabuddy-BM501.zip  ──▶  NotebookLM
  courses, sessions,                         one request at a      Week-01/Session-01_….md       master note
  Lecture Lense transcripts                  time, gentle          Week-01/…slides.pdf           exam podcast
  & notes, materials                                               index.md, README-NotebookLM   Q&A
```

It talks to the same JSON API the coach.tetr.com web app uses (`tetr.mastersunion.in/api`):

| Data | Endpoint |
|---|---|
| Your courses | `GET /v1/users/courses` |
| Sessions of a course (materials, recording links) | `GET /v2/lecture-lense/courses/{termCourseId}/sessions` |
| Per-session transcript, notes, summary, glossary, flashcards | `GET /v2/lecture-lense/sessions/{sessionId}/analysis` |

## Option A: Chrome extension (one click, no token copying)

1. `npm install && npm run build:ext` (copies the shared code into `extension/`).
2. Chrome → `chrome://extensions` → turn on **Developer mode** → **Load unpacked** → pick the `extension/` folder.
3. Open https://coach.tetr.com (signed in). Click **📦 Syllabuddy** (bottom right), pick a course.
   On a course page, that course is starred at the top. The zip downloads when it's done.

The extension runs inside your signed-in tab, reads nothing but your own session, and routes slide
downloads through its background worker.

## Option B: command line

Requires Node 20+.

```bash
npm install
```

### Get your token (once)

1. Sign in to https://coach.tetr.com in Chrome.
2. Open DevTools → Console (⌥⌘J on Mac) and run:
   ```js
   copy(JSON.parse(decodeURIComponent(document.cookie.match(/loginData=([^;]+)/)[1])).token.access.token)
   ```
   This copies your session token to the clipboard.
3. Run `npm run list -- --clipboard`. Syllabuddy saves the token to `.env` (git-ignored) and clears
   your clipboard. From then on you don't need `--clipboard`.

You can also paste it yourself: `cp .env.example .env` and fill in `COACH_TOKEN=`.

## Use

```bash
npm run list                    # your courses with their codes
npm run pack -- BM501           # build output/Syllabuddy-BM501.zip
npm run pack -- BM501 PS501     # several courses
npm run pack -- --all           # every course
```

Then unzip and follow `README-NotebookLM.md` inside the pack.

## What's in a pack

```
Syllabuddy-BM501/
  00-Course-overview.md        course description + session list
  index.md                     course map: every item, its week, file and source URL
  README-NotebookLM.md         how to load it + prompts for the master note and podcast
  Week-01/
    Session-01_What-Makes-A-Brand-….md   summary, takeaways, topics, lecture notes,
                                         glossary, flashcards, materials, full transcript
    Session-01_…__PowerPoint-1.pdf       slides, when publicly downloadable
```

- **Recordings** are not downloaded (too big). Their links are in each session file and `index.md`;
  the full transcript is included instead.
- **Google Slides/Docs/Drive** materials are exported as PDF when they're shared publicly;
  otherwise they stay as links in `index.md`. Files over 50 MB are skipped and listed.

## Privacy & safety

- Uses only **your** token and only **your** courses. Nothing is sent anywhere except coach.tetr.com's
  own API and the material links themselves.
- One request at a time with a short pause, to stay gentle on the platform.
- `.env`, `output/` and `*.zip` are git-ignored. Never commit your token.

## Demo script (60 seconds)

1. `npm run list` → show your real courses.
2. `npm run pack -- BM501` → watch it walk the sessions and write the zip.
3. Open the zip: week folders, session notes with full transcripts, `index.md`.
4. In NotebookLM: upload the files → paste the master-note prompt → play the Audio Overview.

## Roadmap

- Publish the Chrome extension, and keep packs up to date automatically after every lecture
- Our own **living master note** that updates after every lecture, and an exam-countdown podcast
- Sync straight into **Google Drive / OneDrive**; NotebookLM can use Drive folders as sources
- More platforms: Canvas, Moodle, Blackboard
