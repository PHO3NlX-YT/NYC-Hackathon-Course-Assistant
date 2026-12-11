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

function readmeNotebookLM(course) {
  return `# Load this course into NotebookLM

1. Unzip this file.
2. Go to https://notebooklm.google.com and create a new notebook named **${course.code} · ${course.name}**.
3. Click **Add sources → Upload** and drag in every file from the \`Week-XX\` folders
   (the session \`.md\` files and any \`.pdf\` slides), plus \`00-Course-overview.md\`.
   You can skip \`index.md\` and this README.
4. Wait for the sources to finish processing.

## Make your master note
Paste this into the NotebookLM chat, then click **Save to note**:

> Create a master study note for this course. For each week, list the core concepts,
> explain each one in plain language, and include the concrete examples and cases the
> professor used. Add a comparison table where concepts are easy to confuse, and finish
> with the 10 ideas most likely to come up in the exam.

## Make your exam podcast
Open **Studio → Audio Overview → Customize** and paste:

> Brief me before my exam. Walk through the course week by week, focus on the core
> frameworks and the professor's examples, quiz me on the key definitions, and keep it
> under 15 minutes.

## Other useful prompts
- "Make 20 exam-style questions with answers, mixing definitions and application."
- "Which concepts from different weeks connect to each other? Draw it as a mind map."
- "Explain Session 3 to me like I missed the class."
`;
}

/**
 * Build the course pack zip.
 * @returns {Promise<{zip: JSZip, filename: string, stats: object}>}
 */
export async function buildCoursePack(client, course, { JSZip, log = () => {}, download = true, fetchFile = (u) => fetch(u, { redirect: 'follow' }) } = {}) {
  const zip = new JSZip();
  const root = zip.folder(`Syllabuddy-${slug(course.code || course.name, 30)}`);
  const { sessions } = await client.listSessions(course.id);
  log(`${course.code} · ${course.name}: ${sessions.length} sessions`);

  const sorted = [...sessions].sort((a, b) => new Date(a.sessionStartTime || a.sessionDate) - new Date(b.sessionStartTime || b.sessionDate));
  const first = sorted.length ? new Date(sorted[0].sessionDate) : new Date();
  const index = [];
  const stats = { sessions: sorted.length, transcripts: 0, files: 0, links: 0, skipped: 0 };

  root.file(
    '00-Course-overview.md',
    `# ${course.code} · ${course.name}\n\n${course.term ? `- **Term:** ${course.term}\n` : ''}${course.section ? `- **Section:** ${course.section}\n` : ''}- **Sessions:** ${sorted.length}\n\n## Course description\n\n${stripHtml(course.description)}\n\n## Sessions\n\n${sorted.map((s, i) => `${i + 1}. ${fmtDate(s.sessionDate)} — ${s.sessionName}`).join('\n')}\n`
  );
  index.push({ path: '00-Course-overview.md', week: '', title: 'Course overview and session list', source: '' });

  for (let i = 0; i < sorted.length; i++) {
    const s = sorted[i];
    const n = Number(s.sessionName.match(/^Session\s*(\d+)/i)?.[1]) || i + 1; // keep the platform's own numbering
    const week = Math.floor((new Date(s.sessionDate) - first) / (7 * 864e5)) + 1;
    const weekDir = `Week-${pad(week)}`;
    const base = `Session-${pad(n)}_${slug(s.sessionName.replace(/^Session\s*\d+\s*[:\-–]?\s*/i, ''), 50)}`;
    log(`  [${n}/${sorted.length}] ${s.sessionName}`);

    const a = s.analysis?.status === 'completed' || s.analysis ? await client.sessionAnalysis(s.uuid) : null;
    if (a?.transcript?.length) stats.transcripts++;
    const materials = sessionMaterials(s);

    const md = sessionMarkdown({ course, s, n, week, a, materials });
    const mdPath = `${weekDir}/${base}.md`;
    root.file(mdPath, md);
    index.push({ path: mdPath, week, title: `Session ${n} notes + transcript: ${s.sessionName}`, source: `coach.tetr.com session ${s.uuid}` });

    for (const m of materials) {
      let r = { skipped: 'link only' };
      if (download) r = await tryDownload(m, log, fetchFile);
      if (r.data) {
        const p = `${weekDir}/${base}__${slug(m.title, 40)}.${r.ext}`;
        root.file(p, r.data);
        stats.files++;
        index.push({ path: p, week, title: `${m.kind}: ${m.title}`, source: m.url });
        log(`      + ${m.title} (${Math.round(r.bytes / 1024)} KB)`);
      } else {
        stats.links++;
        if (!/link only/.test(r.skipped)) stats.skipped++;
        index.push({ path: '(link only)', week, title: `${m.kind}: ${m.title} — ${r.skipped}`, source: m.url });
      }
    }
    if (s.sessionRecording) index.push({ path: '(link only)', week, title: `Recording: ${s.sessionName}`, source: s.sessionRecording });
  }

  root.file(
    'index.md',
    `# ${course.code} · ${course.name} — course map\n\nGenerated by Syllabuddy on ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC.\n\n| Week | Item | File in this pack | Source |\n|---|---|---|---|\n${index
      .map((r) => `| ${r.week} | ${r.title.replace(/\|/g, '/')} | ${r.path} | ${r.source ? r.source.replace(/\|/g, '%7C') : ''} |`)
      .join('\n')}\n`
  );
  root.file('README-NotebookLM.md', readmeNotebookLM(course));

  return { zip, filename: `Syllabuddy-${slug(course.code || course.name, 30)}.zip`, stats };
}
