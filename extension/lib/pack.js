// Builds one NotebookLM-ready course pack (a JSZip) for one course.
// Runs in Node 20+ and in the browser: pass a JSZip constructor, and optionally a fetchFile(url)
// that returns a Response-like object (the Chrome extension routes downloads through its background worker).

const MAX_BYTES = 50 * 1024 * 1024; // skip files over ~50 MB

const slug = (s, max = 60) =>
  (s || 'untitled')
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, max)
    .replace(/-+$/, '') || 'untitled';

const pad = (n) => String(n).padStart(2, '0');
const stripHtml = (h) =>
  (h || '')
    .replace(/<\/(p|li|h\d)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li>/gi, '- ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&rsquo;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
const fmtDate = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const withHttps = (u) => (u && !/^https?:\/\//i.test(u) ? `https://${u}` : u);

// All materials attached to a session, normalized.
function sessionMaterials(s) {
  const out = [];
  const add = (kind, m) => {
    const url = withHttps(m.url || m.preReadLink || '');
    if (!url && !m.key) return;
    out.push({ kind, title: (m.title || m.fileName || '').trim() || kind, url, key: m.key || '', fileName: m.fileName || '', isUpload: !!m.isUpload });
  };
  (s.preReadJson || []).forEach((m) => add('Pre-read', m));
  (s.inClassUploadMaterialMultiple || []).forEach((m) => add('In-class', m));
  (s.outClassUploadMaterialMultiple || []).forEach((m) => add('Post-class', m));
  return out;
}

const looksLikeVideo = (m) => /record|zoom|video|\.mp4|\.mov|\.m4v/i.test(`${m.title} ${m.url} ${m.fileName}`);

// Where a material can be downloaded as a file NotebookLM accepts, if anywhere.
function downloadUrl(m) {
  const u = m.url || '';
  let id;
  if ((id = u.match(/docs\.google\.com\/presentation\/d\/([\w-]+)/)?.[1])) return { url: `https://docs.google.com/presentation/d/${id}/export/pdf`, ext: 'pdf' };
  if ((id = u.match(/docs\.google\.com\/document\/d\/([\w-]+)/)?.[1])) return { url: `https://docs.google.com/document/d/${id}/export?format=pdf`, ext: 'pdf' };
  if ((id = u.match(/drive\.google\.com\/file\/d\/([\w-]+)/)?.[1])) return { url: `https://drive.google.com/uc?export=download&id=${id}`, ext: null };
  if (/cdn-assets\.coachlms\.org|assets-cdn\.(coachlms\.org|mastersunion\.in)/.test(u)) return { url: u, ext: null };
  if (!u && m.key) return { url: `https://cdn-assets.coachlms.org/${m.key}`, ext: null };
  return null;
}

const EXT_BY_TYPE = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'text/plain': 'txt',
  'text/markdown': 'md',
};

// Guess a file type from its first bytes.
function sniff(b) {
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return 'pdf';
  if (b[0] === 0x50 && b[1] === 0x4b) return 'pptx'; // zip-based Office file; most course materials here are decks
  return 'bin';
}

// Fetch a material if it is publicly downloadable and small enough.
async function tryDownload(m, log, fetchFile) {
  const d = downloadUrl(m);
  if (!d || looksLikeVideo(m)) return { skipped: looksLikeVideo(m) ? 'recording/video (link only)' : 'link only' };
  try {
    const res = await fetchFile(d.url);
    const type = (res.headers.get('content-type') || '').split(';')[0].trim();
    const len = Number(res.headers.get('content-length') || 0);
    if (!res.ok) return { skipped: `not downloadable (${res.status})` };
    if (type.startsWith('text/html')) return { skipped: 'needs Google sign-in (link only)' };
    if (type.startsWith('video/') || type.startsWith('audio/')) return { skipped: 'recording/video (link only)' };
    if (len > MAX_BYTES) return { skipped: `over 50 MB (${Math.round(len / 1e6)} MB)` };
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > MAX_BYTES) return { skipped: `over 50 MB (${Math.round(buf.byteLength / 1e6)} MB)` };
    const dispName = (res.headers.get('content-disposition') || '').match(/filename\*?=(?:UTF-8'')?"?([^";]+)/i)?.[1] || '';
    const fromName = (n) => (n.includes('.') ? n.split('.').pop().toLowerCase() : '');
    const ext = d.ext || EXT_BY_TYPE[type] || fromName(decodeURIComponent(dispName)) || fromName(m.fileName) || sniff(buf);
    return { data: buf, ext, bytes: buf.byteLength };
  } catch (e) {
    log(`    ! ${m.title}: ${e.message}`);
    return { skipped: 'download failed (link only)' };
  }
}

function sessionMarkdown({ course, s, n, week, a, materials }) {
  const L = [];
  L.push(`# ${course.code ? course.code + ' · ' : ''}Session ${n}: ${s.sessionName.replace(/^Session\s*\d+\s*[:\-–]?\s*/i, '')}`);
  L.push('');
  L.push(`- **Course:** ${course.name}`);
  L.push(`- **Week:** ${week} · **Date:** ${fmtDate(s.sessionDate)}${s.fromTime ? ` · ${s.fromTime}–${s.toTime} (${s.timezone || ''})` : ''}`);
  if (s.Faculty?.firstName || s.Faculty?.name) L.push(`- **Faculty:** ${s.Faculty.name || `${s.Faculty.firstName} ${s.Faculty.lastName || ''}`.trim()}`);
  if (s.sessionRecording) L.push(`- **Recording:** ${s.sessionRecording}`);
  L.push('');
  const desc = stripHtml(s.description);
  if (desc) L.push('## Session description', '', desc, '');
  if (a?.summary) L.push('## Summary', '', a.summary, '');
  if (a?.keyTakeaways?.length) L.push('## Key takeaways', '', ...a.keyTakeaways.map((t) => `- ${t}`), '');
  if (a?.sessionTopics?.length) {
    L.push('## Topics covered', '');
    for (const t of a.sessionTopics) {
      L.push(`### ${t.title}`, '', t.description || '');
      if (t.keyConcepts?.length) L.push('', `Key concepts: ${t.keyConcepts.join(', ')}`);
      L.push('');
    }
  }
  if (a?.markdownNotes) L.push('## Lecture notes', '', a.markdownNotes.replace(/^(#{1,4}) /gm, '##$1 '), '');
  if (a?.glossary?.length) L.push('## Glossary', '', ...a.glossary.map((g) => `- **${g.term}:** ${g.definition}`), '');
  const cards = a?.generations?.flashcards?.content?.cards;
  if (Array.isArray(cards) && cards.length) {
    L.push('## Flashcards', '');
    for (const c of cards) {
      const q = c.front || c.question || c.term || '';
      const ans = c.back || c.answer || c.definition || '';
      if (q) L.push(`- **Q:** ${q}`, `  **A:** ${ans}`);
    }
    L.push('');
  }
  if (materials.length) {
    L.push('## Materials', '');
    for (const m of materials) L.push(`- ${m.kind}: ${m.title}${m.url ? ` — ${m.url}` : ''}`);
    L.push('');
  }
  if (a?.transcript?.length) {
    L.push('## Full transcript', '');
    for (const t of a.transcript) L.push(`[${t.start}] ${t.text}`);
    L.push('');
  } else {
    L.push('_No transcript available for this session yet._', '');
  }
  return L.join('\n');
}

// Prompts shown by the extension and the CLI after a pack is built.
export const PROMPTS = {
  masterNote:
    "Create a master study note for this course. For each week, list the core concepts, explain each one in plain language, and include the concrete examples and cases the professor used. Add a comparison table where concepts are easy to confuse, and finish with the 10 ideas most likely to come up in the exam.",
  podcast:
    "Brief me before my exam. Walk through the course week by week, focus on the core frameworks and the professor's examples, quiz me on the key definitions, and keep it under 15 minutes.",
};

export const HOW_TO = [
  'Unzip the download: you get one folder.',
  'Open it, select all files (⌘A / Ctrl+A).',
  'In NotebookLM: New notebook → drag the files onto "Add sources". Every file is a source.',
  'Paste the master-note prompt in the chat, then "Save to note".',
  'Studio → Audio Overview → Customize → paste the podcast prompt.',
];

// NotebookLM's free plan allows 50 sources per notebook; stay safely under it.
const MAX_SOURCES = 45;

/**
 * Build the course pack zip. It unzips to ONE flat folder where every file is a
 * NotebookLM source, so the student can select all and drag once.
 * @returns {Promise<{zip: JSZip, filename: string, stats: object}>}
 */
// One folder name per course; two sections of the same course get the section added.
export function folderNames(courses) {
  const count = {};
  courses.forEach((c) => (count[c.code] = (count[c.code] || 0) + 1));
  return courses.map((c) => `Syllabuddy-${slug(c.code || c.name, 30)}${count[c.code] > 1 ? '-' + slug(c.section || c.id.slice(0, 8), 30) : ''}`);
}

export async function buildCoursePack(client, course, { JSZip, zip: into, folder, log = () => {}, download = true, fetchFile = (u) => fetch(u, { redirect: 'follow' }) } = {}) {
  // Pass `zip` to add this course as one more folder in a multi-course download.
  const zip = into || new JSZip();
  const name = folder || `Syllabuddy-${slug(course.code || course.name, 30)}`;
  const root = zip.folder(name);
  const { sessions } = await client.listSessions(course.id);
  log(`${course.code} · ${course.name}: ${sessions.length} sessions`);

  const sorted = [...sessions].sort((a, b) => new Date(a.sessionStartTime || a.sessionDate) - new Date(b.sessionStartTime || b.sessionDate));
  const first = sorted.length ? new Date(sorted[0].sessionDate) : new Date();
  const index = [];
  const notes = []; // { week, file, md }
  const binaries = []; // { file, data }
  const stats = { sessions: sorted.length, transcripts: 0, files: 0, links: 0, skipped: 0, sources: 0 };

  for (let i = 0; i < sorted.length; i++) {
    const s = sorted[i];
    const n = Number(s.sessionName.match(/^Session\s*(\d+)/i)?.[1]) || i + 1; // keep the platform's own numbering
    const week = Math.floor((new Date(s.sessionDate) - first) / (7 * 864e5)) + 1;
    // Week and session in the file name keep the files in course order in NotebookLM.
    const base = `W${pad(week)}-S${pad(n)}_${slug(s.sessionName.replace(/^Session\s*\d+\s*[:\-–]?\s*/i, ''), 50)}`;
    log(`  [${i + 1}/${sorted.length}] ${s.sessionName}`);

    const a = s.analysis?.status === 'completed' || s.analysis ? await client.sessionAnalysis(s.uuid) : null;
    if (a?.transcript?.length) stats.transcripts++;
    const materials = sessionMaterials(s);

    notes.push({ week, file: `${base}.md`, md: sessionMarkdown({ course, s, n, week, a, materials }) });
    index.push({ week, title: `Session ${n}: notes + transcript`, file: `${base}.md`, source: `coach.tetr.com session ${s.uuid}` });

    for (const m of materials) {
      let r = { skipped: 'link only' };
      if (download) r = await tryDownload(m, log, fetchFile);
      if (r.data) {
        const file = `${base}_${slug(m.title, 30)}.${r.ext}`;
        binaries.push({ file, data: r.data });
        stats.files++;
        index.push({ week, title: `${m.kind}: ${m.title}`, file, source: m.url });
        log(`      + ${m.title} (${Math.round(r.bytes / 1024)} KB)`);
      } else {
        stats.links++;
        if (!/link only/.test(r.skipped)) stats.skipped++;
        index.push({ week, title: `${m.kind}: ${m.title} (${r.skipped})`, file: 'link only', source: m.url });
      }
    }
    if (s.sessionRecording) index.push({ week, title: `Recording: ${s.sessionName}`, file: 'link only', source: s.sessionRecording });
  }

  // Too many sources for one notebook? Merge the session notes per week.
  let noteFiles = notes;
  if (notes.length + binaries.length + 1 > MAX_SOURCES) {
    const byWeek = new Map();
    for (const x of notes) byWeek.set(x.week, [...(byWeek.get(x.week) || []), x]);
    noteFiles = [...byWeek].map(([week, xs]) => ({ week, file: `W${pad(week)}_All-sessions.md`, md: xs.map((x) => x.md).join('\n\n---\n\n') }));
    for (const r of index) if (/\.md$/.test(r.file)) r.file = `W${pad(r.week)}_All-sessions.md`;
    log(`  (merged session notes per week to stay under NotebookLM's source limit)`);
  }

  // The overview doubles as the course map, so it's a useful source too.
  root.file(
    `00_${slug(course.code, 20)}_Course-overview.md`,
    `# ${course.code} · ${course.name}\n\n${course.term ? `- **Term:** ${course.term}\n` : ''}${course.section ? `- **Section:** ${course.section}\n` : ''}- **Sessions:** ${sorted.length}\n- **Packed by Syllabuddy:** ${new Date().toISOString().slice(0, 10)}\n\n## Course description\n\n${stripHtml(course.description)}\n\n## Sessions\n\n${sorted
      .map((s) => `- ${fmtDate(s.sessionDate)} · ${s.sessionName}`)
      .join('\n')}\n\n## Course map (every item and where it comes from)\n\n| Week | Item | File | Source |\n|---|---|---|---|\n${index
      .map((r) => `| ${r.week} | ${r.title.replace(/\|/g, '/')} | ${r.file} | ${r.source ? r.source.replace(/\|/g, '%7C') : ''} |`)
      .join('\n')}\n`
  );
  for (const x of noteFiles) root.file(x.file, x.md);
  for (const b of binaries) root.file(b.file, b.data);
  stats.sources = 1 + noteFiles.length + binaries.length;

  return { zip, filename: `${name}.zip`, stats };
}
