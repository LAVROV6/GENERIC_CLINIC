/**
 * Frontend ↔ backend contract: every API call written in apps/frontend/src must hit a real
 * backend route (right path AND method). The /api catch-all answers {error:'not_found'} with no
 * message, while real routes name what was missing ("client not found"), which tells them apart.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { agentFor } from './helpers';

const FRONTEND = path.resolve(__dirname, '../../frontend/src');
const ID = '00000000-0000-4000-8000-000000000000';
// Paths the frontend builds from variables; kept in sync by hand (the test fails if a new one appears).
const DYNAMIC: Record<string, string[]> = {
  '/settings/${path}': ['/settings/treatment-types', '/settings/doctors', '/settings/locations', '/settings/templates'],
  '/settings/${path}/${id}': ['/settings/treatment-types/ID', '/settings/doctors/ID', '/settings/locations/ID', '/settings/templates/ID'],
  '${base}/${id}/invoice': ['/clients/ID/quotes/ID/invoice'],
  '${base}/${q.id}/pdf': ['/clients/ID/quotes/ID/pdf'],
};
// Calls whose URL is a variable: the concrete URLs passed in (found in the same file).
const VIA_VARIABLE: [string, string][] = [
  ['PUT', '/settings/system/clinic'], ['PUT', '/settings/system/readiness'],
  ['PATCH', '/documents/ID'], ['PATCH', '/clients/ID/communications/ID'], ['PATCH', '/tasks/ID'],
  ['DELETE', '/clients/ID/flights/ID'], ['DELETE', '/documents/ID'],
];

const METHOD: Record<string, string> = { get: 'GET', post: 'POST', patch: 'PATCH', put: 'PUT', del: 'DELETE', upload: 'POST' };

function* files(dir: string): Generator<string> {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* files(p);
    else if (/\.tsx?$/.test(e.name)) yield p;
  }
}

/** Turns a template like `/clients/${id}/${x ? 'archive' : 'unarchive'}?q=${q}` into concrete paths. */
function expand(tpl: string): string[] {
  if (DYNAMIC[tpl]) return DYNAMIC[tpl].map((p) => p.replaceAll('ID', ID));
  let outs = [''];
  const re = /\$\{([^}]*)\}/g;
  let last = 0;
  for (let m; (m = re.exec(tpl)); ) {
    const before = tpl.slice(last, m.index);
    outs = outs.map((o) => o + before);
    last = m.index + m[0].length;
    if (!before.endsWith('/')) return outs.map(strip); // ${…} glued to text = query suffix: drop the rest
    const literals = [...m[1].matchAll(/'([^']*)'/g)].map((x) => x[1]).filter(Boolean);
    outs = outs.flatMap((o) => (literals.length ? literals.map((l) => o + l) : [o + ID]));
  }
  return outs.map((o) => strip(o + tpl.slice(last)));
}
const strip = (p: string) => p.split('?')[0];

function frontendCalls(): { method: string; path: string; tpl: string; file: string }[] {
  const out: { method: string; path: string; tpl: string; file: string }[] = [];
  const unresolved: string[] = [];
  const re = /(?:api\.(get|post|patch|put|del|upload)(?:<[^()]*>)?\(|downloadFile\('(GET|POST)',\s*|openFile\()(?:`([^`]*)`|'([^']*)'|([A-Za-z_.]+))/g;
  for (const file of files(FRONTEND)) {
    const src = fs.readFileSync(file, 'utf8');
    for (const m of src.matchAll(re)) {
      const method = m[1] ? METHOD[m[1]] : m[2] ?? 'GET';
      const tpl = m[3] ?? m[4];
      const rel = path.relative(FRONTEND, file);
      if (tpl === undefined) {
        if (!(rel === 'lib/api.ts')) unresolved.push(`${rel}: ${m[0]}`); // variable URL: must be listed in VIA_VARIABLE
        continue;
      }
      if (tpl.startsWith('$') && !DYNAMIC[tpl]) { unresolved.push(`${rel}: ${tpl}`); continue; }
      for (const p of expand(tpl)) out.push({ method, path: p, tpl, file: rel });
    }
  }
  expect(unresolved.filter((u) => !/(ClientDetailPage|SettingsPage)\.tsx: api\.(del|patch|put)\(url/.test(u))).toEqual([]);
  for (const [method, p] of VIA_VARIABLE) out.push({ method, path: p.replaceAll('ID', ID), tpl: p, file: '(variable url)' });
  return out;
}

describe('frontend ↔ backend API contract', () => {
  it('every frontend API call maps to an existing backend route', async () => {
    const calls = frontendCalls();
    expect(calls.length).toBeGreaterThan(80);
    const a = await agentFor(['admin']);
    // Logging out ends the session, so do it last.
    calls.sort((x, y) => Number(x.path === '/api/auth/logout' || x.path === '/auth/logout') - Number(y.path === '/auth/logout'));
    const missing: string[] = [];
    const crashed: string[] = [];
    const seen = new Set<string>();
    for (const c of calls) {
      const key = `${c.method} ${c.path}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const agentCall = { GET: a.get, POST: a.post, PATCH: a.patch, PUT: a.put, DELETE: a.del }[c.method]!;
      const res = await agentCall(`/api${c.path}`);
      if (res.status === 404 && res.body?.error === 'not_found' && !res.body.message) missing.push(`${key}   (${c.file}: ${c.tpl})`);
      if (res.body?.error === 'internal_error') crashed.push(`${key} → ${res.status} ${JSON.stringify(res.body)}`);
    }
    expect({ missing, crashed }).toEqual({ missing: [], crashed: [] });
  });
});
