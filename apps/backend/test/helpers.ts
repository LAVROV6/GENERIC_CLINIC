import request from 'supertest';
import type { RoleKey } from '@ivf/shared';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { hashPassword } from '../src/auth/auth.service';

export const app = createApp();
export const PASSWORD = 'TestPassword123';
let n = 0;

export async function createUser(roles: RoleKey[], email = `user${++n}-${Date.now()}@test.local`) {
  const roleRows = await prisma.role.findMany({ where: { key: { in: roles } } });
  return prisma.user.create({
    data: { email, name: `Test ${roles.join('+')} ${n}`, passwordHash: await hashPassword(PASSWORD), roles: { create: roleRows.map((r) => ({ roleId: r.id })) } },
  });
}

/** Logged-in supertest agent that sends the CSRF header on every request. */
export async function agentFor(roles: RoleKey[]) {
  const user = await createUser(roles);
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').set('X-Requested-With', 'ivf-app').send({ email: user.email, password: PASSWORD });
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
  const wrap = (m: 'get' | 'post' | 'patch' | 'put' | 'delete') => (url: string) => agent[m](url).set('X-Requested-With', 'ivf-app');
  return { user, agent, get: wrap('get'), post: wrap('post'), patch: wrap('patch'), put: wrap('put'), del: wrap('delete') };
}
export type TestAgent = Awaited<ReturnType<typeof agentFor>>;

export async function makeClient(a: TestAgent, over: Record<string, unknown> = {}) {
  const res = await a.post('/api/clients').send({
    firstName: 'Amina', lastName: `Test${++n}${Date.now()}`, preferredLanguage: 'fr', email: `c${n}${Date.now()}@mail.test`, ...over,
  });
  if (res.status !== 201) throw new Error(`client create failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as { id: string; reference: string; firstName: string; lastName: string };
}

export const inDays = (d: number, hour = 9) => {
  const t = new Date();
  t.setUTCDate(t.getUTCDate() + d);
  t.setUTCHours(hour, 0, 0, 0);
  return t;
};
