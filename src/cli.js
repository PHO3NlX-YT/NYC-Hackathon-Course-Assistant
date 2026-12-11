#!/usr/bin/env node
// Syllabuddy CLI
//   npm run list                      -> list your courses
//   npm run pack -- BM501             -> build Syllabuddy-BM501.zip (by course code or id)
//   npm run pack -- BM501 PS501       -> several courses
//   npm run pack -- --term 5          -> every course of one semester
//   npm run pack -- --all             -> every course
// Token: COACH_TOKEN in .env, or --clipboard to read it from the macOS clipboard.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { join } from 'node:path';
import { createClient } from './coach.js';
import { buildCoursePack, HOW_TO, PROMPTS } from './pack.js';
import JSZip from 'jszip';

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const targets = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--term');

function loadEnv() {
  if (!existsSync('.env')) return;
  for (const line of readFileSync('.env', 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}

function getToken() {
  loadEnv();
  let t = process.env.COACH_TOKEN;
  if (flag('--clipboard') || !t) {
    try {
      const clip = execSync('pbpaste', { encoding: 'utf8' }).trim();
      if (/^eyJ[\w-]+\.[\w-]+\.[\w-]+$/.test(clip)) {
        t = clip;
        // Remember it for next time (.env is git-ignored).
        const env = existsSync('.env') ? readFileSync('.env', 'utf8').replace(/^COACH_TOKEN=.*\n?/m, '') : '';
        writeFileSync('.env', `${env}${env && !env.endsWith('\n') ? '\n' : ''}COACH_TOKEN=${clip}\n`, { mode: 0o600 });
        execSync('pbcopy', { input: '' }); // clear the clipboard
      }
    } catch {}
  }
  if (!t) {
    console.error('No token found. Put COACH_TOKEN=... in .env, or copy your token and run with --clipboard.\nSee README.md, "Get your token".');
    process.exit(1);
  }
  return t;
}

const log = (...m) => console.log(...m);
const client = createClient(getToken(), { log });
const outDir = process.env.OUT_DIR || 'output';

const courses = await client.listCourses();

if (flag('--list') || (!targets.length && !flag('--all') && !flag('--term'))) {
  log(`\nYour courses (${courses.length}):\n`);
  for (const c of courses) log(`  ${c.code.padEnd(12)} ${c.name}${c.term ? `  [${c.term}${c.section ? ', ' + c.section : ''}]` : ''}  id=${c.id}`);
  log(`\nBuild a pack:  npm run pack -- <CODE or id>`);
  process.exit(0);
}

let picked = flag('--all') ? courses : [];
// --term "Term 5": every course of one semester
const ti = args.indexOf('--term');
if (ti >= 0) {
  const term = (args[ti + 1] || '').toLowerCase();
  picked.push(...courses.filter((c) => c.term.toLowerCase() === term || c.term.replace(/\D/g, '') === term.replace(/\D/g, '')));
  if (!picked.length) console.error(`No courses in term "${args[ti + 1]}". Run: npm run list`);
}
for (const t of targets) {
  const hits = courses.filter((c) => c.id === t || c.code.toLowerCase() === t.toLowerCase());
  if (!hits.length) console.error(`No course matches "${t}". Run: npm run list`);
  picked.push(...hits);
}

mkdirSync(outDir, { recursive: true });
for (const c of picked) {
  const { sessions } = await client.listSessions(c.id);
  if (!sessions.length) {
    log(`- ${c.code} (${c.id}): no sessions yet, skipped`);
    continue;
  }
  const { zip, filename, stats } = await buildCoursePack(client, c, { JSZip, log });
  if (!stats.transcripts && !stats.files && !stats.links) {
    log(`- ${c.code}: no content yet, skipped`);
    continue;
  }
  // Two sections of the same course share a code: keep both packs apart.
  const sameCode = picked.filter((p) => p.code === c.code).length > 1;
  const name = sameCode ? filename.replace('.zip', `-${c.id.slice(0, 8)}.zip`) : filename;
  const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  writeFileSync(join(outDir, name), buf);
  log(`\n✔ ${join(outDir, name)}  (${(buf.length / 1e6).toFixed(2)} MB) · ${stats.sessions} sessions, ${stats.transcripts} transcripts, ${stats.files} slide files, ${stats.sources} NotebookLM sources\n`);
}

if (picked.length) {
  log('Load into NotebookLM:');
  HOW_TO.forEach((t, i) => log(`  ${i + 1}. ${t}`));
  log(`\nMaster-note prompt:\n  ${PROMPTS.masterNote}\n\nPodcast prompt:\n  ${PROMPTS.podcast}\n`);
}
