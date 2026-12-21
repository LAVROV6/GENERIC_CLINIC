import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { agentFor, app } from './helpers';

let server: http.Server;
let base: string;
beforeAll(async () => {
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

/** Opens the live stream with a session cookie; collects what arrives. */
function openStream(cookie: string) {
  const received: string[] = [];
  let ended = false;
  let status = 0;
  const req = http.get(`${base}/api/events`, { headers: { Cookie: cookie } }, (res) => {
    status = res.statusCode ?? 0;
    res.setEncoding('utf8');
    res.on('data', (c: string) => received.push(c));
    res.on('end', () => { ended = true; });
  });
  return { received, ended: () => ended, status: () => status, close: () => req.destroy() };
}
const cookieOf = async (a: Awaited<ReturnType<typeof agentFor>>) => {
  const jar = (a.agent as unknown as { jar: { getCookies: (o: object) => { name: string; value: string }[] } }).jar;
  return jar.getCookies({ domain: '127.0.0.1', path: '/', script: false, secure: false }).map((c) => `${c.name}=${c.value}`).join('; ');
};
const waitFor = async (cond: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!cond() && Date.now() < end) await new Promise((r) => setTimeout(r, 25));
  return cond();
};

describe('live updates', () => {
  it("tells other users' browsers when someone saves, but not on reads", async () => {
    const watcher = await agentFor(['viewer']);
    const editor = await agentFor(['coordinator']);
    const stream = openStream(await cookieOf(watcher));
    expect(await waitFor(() => stream.status() === 200)).toBe(true);

    await editor.get('/api/dashboard'); // a read: no signal
    await new Promise((r) => setTimeout(r, 400));
    expect(stream.received.join('')).not.toContain('event: change');

    expect((await editor.post('/api/tasks').send({ title: 'Live update check' })).status).toBe(201);
    expect(await waitFor(() => stream.received.join('').includes('event: change'))).toBe(true);
    stream.close();
  });

  it('refuses the stream without a session and closes it on logout', async () => {
    const anon = openStream('');
    expect(await waitFor(() => anon.status() === 401)).toBe(true);

    const a = await agentFor(['coordinator']);
    const stream = openStream(await cookieOf(a));
    expect(await waitFor(() => stream.status() === 200)).toBe(true);
    expect((await a.post('/api/auth/logout')).status).toBe(200);
    expect(await waitFor(() => stream.ended())).toBe(true);
  });
});
