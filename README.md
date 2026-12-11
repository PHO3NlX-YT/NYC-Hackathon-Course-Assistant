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
coach.tetr.com  ──(your own session)──▶  Syllabuddy  ──▶  Syllabuddy-BM501.zip  ──(one drag)──▶  NotebookLM
  courses, sessions,                     one request at     one flat folder:                    master note
  Lecture Lense transcripts              a time, gentle     every file is a source              exam podcast
  & notes, materials                                                                            Q&A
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
3. Open https://coach.tetr.com (signed in). Click **📦 Syllabuddy** (bottom right).
4. Tick courses, or tick a semester to select all its courses, then **Download**. On a course page,
   that course is starred and pre-selected. Several courses come as one zip with one flat folder per
   course: make one NotebookLM notebook per folder.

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
npm run pack -- --term 5        # every course of one semester
npm run pack -- --all           # every course
```

The command prints the NotebookLM steps and the two prompts when it's done.

## What's in a pack

The zip unzips to **one flat folder, and every file in it is a NotebookLM source**. NotebookLM can't
upload folders, so: open the folder, select all (⌘A), drag onto "Add sources". Done.

```
Syllabuddy-BM501/
  00_BM501_Course-overview.md                 course description, session list, and the course map
                                              (every item, its week, its file and source URL)
  W01-S01_What-Makes-A-Brand-….md            summary, takeaways, topics, lecture notes, glossary,
                                              flashcards, materials, full transcript
  W01-S01_What-Makes-A-Brand-…_PowerPoint-1.pdf   the session's slides, when publicly downloadable
  W01-S03_…
```

- File names start with week and session (`W01-S03`), so NotebookLM lists them in course order.
- NotebookLM's free plan allows 50 sources per notebook. If a course would go over 45, session notes are
  merged into one file per week (`W01_All-sessions.md`).
- **Recordings** are not downloaded: they're protected on the platform. Their links are in each session
  file and the course map, and the full transcript is included instead.
- **Google Slides/Docs/Drive** materials are exported as PDF when they're shared with a link;
  otherwise they stay as links in the course map. Files over 50 MB are skipped and listed.

## Load it into NotebookLM

1. Unzip, open the folder, select all files.
2. In NotebookLM: **New notebook** → drag the files onto **Add sources**.
3. Master note: paste into the chat, then **Save to note**:
   > Create a master study note for this course. For each week, list the core concepts, explain each one in plain language, and include the concrete examples and cases the professor used. Add a comparison table where concepts are easy to confuse, and finish with the 10 ideas most likely to come up in the exam.
4. Exam podcast: **Studio → Audio Overview → Customize**, paste:
   > Brief me before my exam. Walk through the course week by week, focus on the core frameworks and the professor's examples, quiz me on the key definitions, and keep it under 15 minutes.

The extension shows these steps after the download, with **Copy prompt** buttons.

## Privacy & safety

- Courses with no sessions held yet, or with no content, are left out automatically.
- Uses only **your** token and only **your** courses. Nothing is sent anywhere except coach.tetr.com's
  own API and the material links themselves.
- One request at a time with a short pause, to stay gentle on the platform.
- `.env`, `output/` and `*.zip` are git-ignored. Never commit your token.

## Demo script (60 seconds)

1. `npm run list` → show your real courses.
2. `npm run pack -- BM501` → watch it walk the sessions and write the zip.
3. Unzip: one folder, every file a source. Select all, drag into a new NotebookLM notebook.
4. Click **Copy master-note prompt** in the panel → paste in NotebookLM → then play the Audio Overview.

## Roadmap

- Publish the Chrome extension, and keep packs up to date automatically after every lecture
- Our own **living master note** that updates after every lecture, and an exam-countdown podcast
- Sync straight into **Google Drive / OneDrive**; NotebookLM can use Drive folders as sources
- More platforms: Canvas, Moodle, Blackboard
