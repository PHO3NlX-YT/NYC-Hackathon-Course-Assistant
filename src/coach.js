// Minimal client for the coach.tetr.com backend (tetr.mastersunion.in).
// Uses the student's own Bearer token, the same one the web app uses.
// Works in Node 20+ and in the browser (plain fetch).

export const API_BASE = 'https://tetr.mastersunion.in/api';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createClient(token, { delayMs = 350, log = () => {} } = {}) {
  if (!token) throw new Error('Missing coach.tetr.com token (COACH_TOKEN).');
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' };

  // One request at a time, with a small pause, to stay gentle on the platform.
  let last = 0;
  async function get(path) {
    const wait = last + delayMs - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    const res = await fetch(`${API_BASE}/${path}`, { headers });
    if (res.status === 401) throw new Error('Token rejected (401). Copy a fresh token from coach.tetr.com.');
    if (!res.ok) throw new Error(`GET ${path} -> ${res.status}`);
    return res.json();
  }

  return {
    // Every course the student is enrolled in, across terms.
    // Courses with no session held yet are left out: they have nothing to pack.
    async listCourses({ includeEmpty = false } = {}) {
      const j = await get('v1/users/courses?classType=&courseType=&termData=&isPlacement=&termCourseId=');
      const seen = new Set();
      const now = Date.now();
      return (j.data || [])
        .filter((c) => c.coursePurpose === 'session')
        .map((c) => ({
          id: c.uuid,
          code: (c.CourseMaster?.courseCode || '').trim(),
          name: (c.CourseMaster?.name || '').trim(),
          description: c.description || c.CourseMaster?.description || '',
          term: c.ProgramTerm?.renameTerm || c.ProgramTerm?.displayName || c.ProgramTerm?.term || '',
          section: c.Section?.name || '',
          heldSessions: (c.SessionDetails || []).filter((s) => new Date(s.sessionStartTime || s.sessionDate).getTime() <= now).length,
        }))
        .filter((c) => (seen.has(c.id) ? false : seen.add(c.id)))
        .filter((c) => includeEmpty || c.heldSessions > 0);
    },

    // Sessions of one course, with materials and recording links.
    async listSessions(termCourseId) {
      const j = await get(`v2/lecture-lense/courses/${termCourseId}/sessions`);
      return { course: j.termCourse || {}, sessions: j.sessions || [] };
    },

    // Lecture Lense analysis of one session: transcript, notes, summary, glossary...
    async sessionAnalysis(sessionId) {
      try {
        return await get(`v2/lecture-lense/sessions/${sessionId}/analysis`);
      } catch (e) {
        log(`  (no analysis for session ${sessionId}: ${e.message})`);
        return null;
      }
    },
  };
}
