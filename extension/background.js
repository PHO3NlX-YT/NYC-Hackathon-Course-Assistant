// Downloads course materials (Google Slides PDFs, Drive files) on behalf of the content script,
// since those hosts don't allow cross-origin reads from the coach.tetr.com page.
const MAX = 50 * 1024 * 1024;

function toBase64(buf) {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg?.type !== 'syllabuddy:fetch') return;
  (async () => {
    try {
      const res = await fetch(msg.url, { redirect: 'follow' });
      const h = (n) => res.headers.get(n) || '';
      const len = Number(h('content-length') || 0);
      const type = h('content-type');
      const skipBody = !res.ok || type.startsWith('text/html') || type.startsWith('video/') || len > MAX;
      const buf = skipBody ? new ArrayBuffer(0) : await res.arrayBuffer();
      reply({ ok: res.ok, status: res.status, headers: { 'content-type': type, 'content-length': h('content-length'), 'content-disposition': h('content-disposition') }, b64: buf.byteLength ? toBase64(buf) : '' });
    } catch (e) {
      reply({ ok: false, status: 0, headers: {}, b64: '', error: e.message });
    }
  })();
  return true; // async reply
});
