import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { agentFor, app, createUser, PASSWORD } from './helpers';
import { prisma } from '../src/db';

const H = { 'X-Requested-With': 'ivf-app' };

describe('authentication', () => {
  it('rejects requests without a session', async () => {
    const res = await request(app).get('/api/clients');
    expect(res.status).toBe(401);
  });

  it('logs in, returns permissions and stores an Argon2id hash', async () => {
    const a = await agentFor(['coordinator']);
    const me = await a.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.roles).toEqual(['coordinator']);
    expect(me.body.permissions).toContain('clients:write');
    expect(me.body.permissions).not.toContain('users:manage');
    const u = await prisma.user.findUniqueOrThrow({ where: { id: a.user.id } });
    expect(u.passwordHash.startsWith('$argon2id$')).toBe(true);
  });

  it('sets an httpOnly SameSite=Strict cookie', async () => {
    const u = await createUser(['viewer']);
    const res = await request(app).post('/api/auth/login').set(H).send({ email: u.email, password: PASSWORD });
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
  });

  it('rejects a wrong password with a generic error', async () => {
    const u = await createUser(['viewer']);
    const res = await request(app).post('/api/auth/login').set(H).send({ email: u.email, password: 'wrong-password' });
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('invalid_credentials');
    const unknown = await request(app).post('/api/auth/login').set(H).send({ email: 'nobody@test.local', password: 'x' });
    expect(unknown.body.error).toBe('invalid_credentials');
  });

  it('locks the account after 5 failed attempts', async () => {
    const u = await createUser(['viewer']);
    for (let i = 0; i < 5; i++) await request(app).post('/api/auth/login').set(H).send({ email: u.email, password: 'bad' });
    const res = await request(app).post('/api/auth/login').set(H).send({ email: u.email, password: PASSWORD });
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('account_locked');
  });

  it('requires the CSRF header on state-changing requests', async () => {
    const a = await agentFor(['coordinator']);
    const res = await a.agent.post('/api/clients').send({ firstName: 'X', lastName: 'Y' });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('csrf_check_failed');
  });

  it('revokes the session on logout', async () => {
    const a = await agentFor(['coordinator']);
    expect((await a.post('/api/auth/logout')).status).toBe(200);
    expect((await a.get('/api/auth/me')).status).toBe(401);
  });

  it('lets several users, and the same user on two devices, be logged in at once', async () => {
    const a = await agentFor(['coordinator']);
    const b = await agentFor(['admin']);
    const a2 = request.agent(app);
    expect((await a2.post('/api/auth/login').set('X-Requested-With', 'ivf-app').send({ email: a.user.email, password: PASSWORD })).status).toBe(200);
    for (const x of [a, b]) expect((await x.get('/api/auth/me')).status).toBe(200);
    expect((await a2.get('/api/auth/me')).status).toBe(200);
    // Logging out one session leaves the others signed in.
    expect((await a.post('/api/auth/logout')).status).toBe(200);
    expect((await a.get('/api/auth/me')).status).toBe(401);
    expect((await a2.get('/api/auth/me')).status).toBe(200);
    expect((await b.get('/api/auth/me')).status).toBe(200);
  });

  it('logout clears the cookie even when the session already expired', async () => {
    const a = await agentFor(['coordinator']);
    await prisma.session.updateMany({ where: { userId: a.user.id }, data: { revokedAt: new Date() } });
    const res = await a.post('/api/auth/logout');
    expect(res.status).toBe(200);
    expect(String(res.headers['set-cookie'])).toMatch(/ivf_session=;/);
    expect((await request(app).post('/api/auth/logout').set('X-Requested-With', 'ivf-app')).status).toBe(200);
  });

  it('expires idle sessions', async () => {
    const a = await agentFor(['coordinator']);
    await prisma.session.updateMany({ where: { userId: a.user.id }, data: { lastSeenAt: new Date(Date.now() - 3 * 3600_000) } });
    expect((await a.get('/api/auth/me')).status).toBe(401);
  });

  it('writes audit entries for logins', async () => {
    const a = await agentFor(['viewer']);
    const log = await prisma.auditLog.findFirst({ where: { action: 'login', userId: a.user.id } });
    expect(log).not.toBeNull();
  });
});
