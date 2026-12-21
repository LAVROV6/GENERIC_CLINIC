import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

/** Resets the TEST database (never the dev/prod one) and loads reference data. */
export default async function setup() {
  const url = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:devpass@localhost:5432/ivf_test';
  if (!/test/i.test(url)) throw new Error('Refusing to run tests: TEST_DATABASE_URL must point to a database whose name contains "test".');
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  const { rows } = await client.query(`SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> '_prisma_migrations'`);
  if (rows.length) await client.query(`TRUNCATE ${rows.map((r) => `"${r.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  await client.end();
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  execSync('npx tsx prisma/seed.ts', { cwd: root, env: { ...process.env, DATABASE_URL: url }, stdio: 'inherit' });
}
