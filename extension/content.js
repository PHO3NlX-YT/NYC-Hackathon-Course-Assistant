// Syllabuddy button on coach.tetr.com. Uses the student's own signed-in session.
(() => {
  if (window.__syllabuddy) return;
  window.__syllabuddy = true;

  const token = () => {
    const m = document.cookie.match(/loginData=([^;]+)/);
    try { return m ? JSON.parse(decodeURIComponent(m[1])).token.access.token : null; } catch { return null; }
  };

  // Response-like wrapper around the background worker's fetch.
  const fetchFile = (url) =>
    new Promise((resolve) =>
      chrome.runtime.sendMessage({ type: 'syllabuddy:fetch', url }, (r) => {
        r = r || { ok: false, status: 0, headers: {}, b64: '' };
        resolve({
          ok: r.ok,
          status: r.status,
          headers: { get: (n) => r.headers?.[n.toLowerCase()] || null },
          arrayBuffer: async () => Uint8Array.from(atob(r.b64 || ''), (c) => c.charCodeAt(0)).buffer,
        });
      })
    );

  const css = `
    #cp-btn{position:fixed;right:24px;bottom:96px;z-index:2147483646;background:#B5F827;color:#111;border:0;border-radius:999px;padding:12px 18px;font:600 14px system-ui;box-shadow:0 6px 20px rgba(0,0,0,.35);cursor:pointer}
    #cp-panel{position:fixed;right:24px;bottom:150px;z-index:2147483647;width:380px;max-height:70vh;display:none;flex-direction:column;background:#16181d;color:#eee;border:1px solid #333;border-radius:16px;font:14px system-ui;box-shadow:0 12px 40px rgba(0,0,0,.5);overflow:hidden}
    #cp-panel header{padding:14px 16px;font-weight:700;border-bottom:1px solid #2a2d35;display:flex;justify-content:space-between}
    #cp-panel input{margin:10px 16px;padding:8px 10px;border-radius:8px;border:1px solid #333;background:#0f1115;color:#eee}
    #cp-list{overflow:auto;padding:0 8px 8px}
    #cp-list .cp-term{display:block;padding:10px 8px 4px;font-weight:700;color:#B5F827;cursor:pointer}
    #cp-list .cp-course{display:flex;gap:8px;align-items:flex-start;padding:6px 8px;border-radius:8px;cursor:pointer}
    #cp-list .cp-course:hover{background:#23262e}
    #cp-list input[type=checkbox]{accent-color:#B5F827;margin-top:3px}
    #cp-go{margin:8px 16px;padding:10px;border:0;border-radius:999px;background:#B5F827;color:#111;font:700 14px system-ui;cursor:pointer}
    #cp-go:disabled{opacity:.5;cursor:default}
    #cp-list small{color:#9aa}
    #cp-done{padding:4px 16px 14px;overflow:auto}
    #cp-done ol{margin:6px 0 12px;padding-left:20px;line-height:1.5}
    #cp-done .row{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}
    #cp-done button,#cp-done a{background:#23262e;color:#eee;border:1px solid #3a3f4b;border-radius:999px;padding:7px 12px;font:600 12px system-ui;cursor:pointer;text-decoration:none}
    #cp-done .primary{background:#B5F827;color:#111;border-color:#B5F827}
    #cp-log{white-space:pre-wrap;font:12px ui-monospace,monospace;color:#B5F827;padding:10px 16px;max-height:200px;overflow:auto;border-top:1px solid #2a2d35;display:none}
  `;
  const style = document.createElement('style');
  style.textContent = css;
  document.documentElement.appendChild(style);

  const btn = Object.assign(document.createElement('button'), { id: 'cp-btn', textContent: '📦 Syllabuddy' });
  const panel = document.createElement('div');
  panel.id = 'cp-panel';
  panel.innerHTML = `<header><span>Syllabuddy</span><span id="cp-x" style="cursor:pointer">✕</span></header>
    <input id="cp-q" placeholder="Search your courses…"><div id="cp-list">Loading your courses…</div><button id="cp-go" style="display:none"></button><div id="cp-log"></div>`;
  document.body.append(btn, panel);
  const $ = (id) => panel.querySelector('#' + id);
  const logEl = $('cp-log');
  const log = (...m) => { logEl.style.display = 'block'; logEl.textContent += m.join(' ') + '\n'; logEl.scrollTop = 1e9; };

  let mods, client, courses;
  const picked = new Set();
  const here = new URLSearchParams(location.search).get('termCourseId');
  const termNum = (t) => Number(String(t).match(/\d+/)?.[0] || 0);

  async function init() {
    if (!token()) { $('cp-list').textContent = 'Sign in to coach.tetr.com first.'; return; }
    mods ||= {
      coach: await import(chrome.runtime.getURL('lib/coach.js')),
      pack: await import(chrome.runtime.getURL('lib/pack.js')),
    };
    client ||= mods.coach.createClient(token(), { log });
    courses ||= await client.listCourses();
    if (here && !picked.size) picked.add(here);
    $('cp-q').style.display = '';
    $('cp-q').oninput = (e) => render(e.target.value);
    render();
  }

  // Courses grouped by term, newest first; a term checkbox selects the whole semester.
  function render(q = '') {
    const list = $('cp-list');
    list.innerHTML = '';
    const match = (c) => `${c.code} ${c.name} ${c.term}`.toLowerCase().includes(q.toLowerCase());
    const terms = [...new Set(courses.map((c) => c.term || 'Other'))].sort((x, y) => termNum(y) - termNum(x));
    for (const term of terms) {
      const inTerm = courses.filter((c) => (c.term || 'Other') === term && match(c)).sort((a, b) => (b.id === here) - (a.id === here) || a.code.localeCompare(b.code));
      if (!inTerm.length) continue;
      const all = inTerm.every((c) => picked.has(c.id));
      const head = document.createElement('label');
      head.className = 'cp-term';
      head.innerHTML = `<input type="checkbox" ${all ? 'checked' : ''}> ${term} <small>(${inTerm.length} courses with content, select all)</small>`;
      head.querySelector('input').onchange = (e) => { inTerm.forEach((c) => (e.target.checked ? picked.add(c.id) : picked.delete(c.id))); render(q); };
      list.appendChild(head);
      for (const c of inTerm) {
        const row = document.createElement('label');
        row.className = 'cp-course';
        row.innerHTML = `<input type="checkbox" ${picked.has(c.id) ? 'checked' : ''}><span>${c.id === here ? '⭐ ' : ''}<b>${c.code}</b> ${c.name}<br><small>${c.section || ''}</small></span>`;
        row.querySelector('input').onchange = (e) => { e.target.checked ? picked.add(c.id) : picked.delete(c.id); updateGo(); };
        list.appendChild(row);
      }
    }
    updateGo();
  }

  function updateGo() {
    const go = $('cp-go');
    go.style.display = 'block';
    go.disabled = !picked.size;
    go.textContent = picked.size ? `Download ${picked.size} course${picked.size > 1 ? 's' : ''}` : 'Select courses to download';
  }

  async function build() {
    const chosen = courses.filter((c) => picked.has(c.id));
    if (!chosen.length) return;
    logEl.textContent = '';
    $('cp-go').disabled = true;
    try {
      const { buildCoursePack, folderNames } = mods.pack;
      const names = folderNames(chosen);
      const zip = new window.JSZip();
      const totals = { courses: 0, sessions: 0, sources: 0, files: 0 };
      for (let i = 0; i < chosen.length; i++) {
        log(`— ${i + 1}/${chosen.length}`);
        const { stats } = await buildCoursePack(client, chosen[i], { JSZip: window.JSZip, zip, folder: names[i], log, fetchFile });
        if (!stats.sessions || (!stats.transcripts && !stats.files && !stats.links)) { zip.remove(names[i]); log('  no content yet, skipped'); continue; }
        totals.courses++; totals.sessions += stats.sessions; totals.sources += stats.sources; totals.files += stats.files;
      }
      if (!totals.courses) { log('Nothing to download: none of these courses has sessions yet.'); return; }
      log('Zipping…');
      const terms = [...new Set(chosen.map((c) => c.term).filter(Boolean))];
      const filename = chosen.length === 1 ? `${names[0]}.zip` : `Syllabuddy-${terms.length === 1 ? terms[0].replace(/\s+/g, '-') : 'Courses'}-${totals.courses}-courses.zip`;
      const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: filename });
      a.click();
      log(`✔ ${filename} (${(blob.size / 1e6).toFixed(2)} MB): ${totals.courses} course(s), ${totals.sessions} sessions, ${totals.files} slide files`);
      showDone(filename, totals);
    } catch (e) {
      log('✖ ' + e.message);
    } finally {
      $('cp-go').disabled = false;
    }
  }

  // After download: one-drag instructions and the prompts, ready to copy.
  function showDone(filename, stats) {
    const { HOW_TO, PROMPTS } = mods.pack;
    const list = $('cp-list');
    $('cp-q').style.display = 'none';
    $('cp-go').style.display = 'none';
    const what = stats.courses > 1 ? `one folder per course (${stats.courses}). Make one notebook per course.` : `${stats.sources} files, all NotebookLM sources.`;
    list.innerHTML = `<div id="cp-done"><b>${filename}</b> is downloaded: ${what}<ol>${HOW_TO.map((t) => `<li>${t}</li>`).join('')}</ol>
      <div class="row"><a class="primary" href="https://notebooklm.google.com/" target="_blank" rel="noopener">Open NotebookLM</a>
      <button data-p="masterNote">Copy master-note prompt</button><button data-p="podcast">Copy podcast prompt</button></div>
      <div class="row"><button id="cp-back">← Back to courses</button></div></div>`;
    list.querySelectorAll('[data-p]').forEach((b) => (b.onclick = async () => {
      await navigator.clipboard.writeText(PROMPTS[b.dataset.p]);
      b.textContent = 'Copied ✓';
    }));
    list.querySelector('#cp-back').onclick = () => { $('cp-q').style.display = ''; init(); };
  }

  btn.onclick = () => {
    const open = panel.style.display !== 'flex';
    panel.style.display = open ? 'flex' : 'none';
    if (open) init().catch((e) => ($('cp-list').textContent = 'Error: ' + e.message));
  };
  $('cp-go').onclick = build;
  $('cp-x').onclick = () => (panel.style.display = 'none');
})();
