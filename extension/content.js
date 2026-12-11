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
    #cp-list button{display:block;width:100%;text-align:left;background:none;border:0;color:#eee;padding:8px;border-radius:8px;cursor:pointer}
    #cp-list button:hover{background:#23262e}
    #cp-list small{color:#9aa}
    #cp-log{white-space:pre-wrap;font:12px ui-monospace,monospace;color:#B5F827;padding:10px 16px;max-height:200px;overflow:auto;border-top:1px solid #2a2d35;display:none}
  `;
  const style = document.createElement('style');
  style.textContent = css;
  document.documentElement.appendChild(style);

  const btn = Object.assign(document.createElement('button'), { id: 'cp-btn', textContent: '📦 Syllabuddy' });
  const panel = document.createElement('div');
  panel.id = 'cp-panel';
  panel.innerHTML = `<header><span>Syllabuddy</span><span id="cp-x" style="cursor:pointer">✕</span></header>
    <input id="cp-q" placeholder="Search your courses…"><div id="cp-list">Loading your courses…</div><div id="cp-log"></div>`;
  document.body.append(btn, panel);
  const $ = (id) => panel.querySelector('#' + id);
  const logEl = $('cp-log');
  const log = (...m) => { logEl.style.display = 'block'; logEl.textContent += m.join(' ') + '\n'; logEl.scrollTop = 1e9; };

  let mods, client, courses;
  async function init() {
    if (!token()) { $('cp-list').textContent = 'Sign in to coach.tetr.com first.'; return; }
    mods ||= {
      coach: await import(chrome.runtime.getURL('lib/coach.js')),
      pack: await import(chrome.runtime.getURL('lib/pack.js')),
    };
    client ||= mods.coach.createClient(token(), { log });
    courses ||= await client.listCourses();
    const here = new URLSearchParams(location.search).get('termCourseId');
    const render = (q = '') => {
      const list = $('cp-list');
      list.innerHTML = '';
      const sorted = [...courses].sort((a, b) => (b.id === here) - (a.id === here) || String(b.term).localeCompare(String(a.term), undefined, { numeric: true }));
      for (const c of sorted.filter((c) => `${c.code} ${c.name}`.toLowerCase().includes(q.toLowerCase()))) {
        const b = document.createElement('button');
        b.innerHTML = `${c.id === here ? '⭐ ' : ''}<b>${c.code}</b> ${c.name}<br><small>${c.term}${c.section ? ' · ' + c.section : ''}</small>`;
        b.onclick = () => build(c);
        list.appendChild(b);
      }
    };
    $('cp-q').oninput = (e) => render(e.target.value);
    render();
  }

  async function build(course) {
    logEl.textContent = '';
    try {
      const { zip, filename, stats } = await mods.pack.buildCoursePack(client, course, { JSZip: window.JSZip, log, fetchFile });
      log('Zipping…');
      const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: filename });
      a.click();
      log(`✔ ${filename} (${(blob.size / 1e6).toFixed(2)} MB): ${stats.sessions} sessions, ${stats.transcripts} transcripts, ${stats.files} files`);
      log('Unzip it and drag the files into NotebookLM (see README-NotebookLM.md inside).');
    } catch (e) {
      log('✖ ' + e.message);
    }
  }

  btn.onclick = () => {
    const open = panel.style.display !== 'flex';
    panel.style.display = open ? 'flex' : 'none';
    if (open) init().catch((e) => ($('cp-list').textContent = 'Error: ' + e.message));
  };
  $('cp-x').onclick = () => (panel.style.display = 'none');
})();
