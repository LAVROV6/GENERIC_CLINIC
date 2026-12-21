/**
 * Secure first-run setup: creates an administrator account interactively.
 * Usage: npm run setup:admin   (prompts for name, e-mail and password — nothing is hard-coded)
 * Non-interactive (CI/Docker): ADMIN_EMAIL, ADMIN_NAME, ADMIN_PASSWORD env vars.
 */
import readline from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { passwordSchema } from '@ivf/shared';
import { z } from 'zod';
import { prisma } from '../db';
import { hashPassword } from '../auth/auth.service';

async function main() {
  let email = process.env.ADMIN_EMAIL;
  let name = process.env.ADMIN_NAME;
  let password = process.env.ADMIN_PASSWORD;
  if (!email || !name || !password) {
    const rl = readline.createInterface({ input: stdin, output: stdout });
    email ??= await rl.question('Administrator e-mail: ');
    name ??= await rl.question('Full name: ');
    if (!password) {
      // Hide password input
      const muted = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
      const write = muted._writeToOutput;
      stdout.write('Password (min. 12 chars, upper, lower, digit): ');
      muted._writeToOutput = () => {};
      password = await rl.question('');
      muted._writeToOutput = write;
      stdout.write('\n');
    }
    rl.close();
  }
  email = z.string().trim().toLowerCase().email().parse(email);
  password = passwordSchema.parse(password);
  const role = await prisma.role.findUnique({ where: { key: 'admin' } });
  if (!role) throw new Error('Roles not found — run "npm run db:seed" first.');
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) throw new Error(`A user with e-mail ${email} already exists.`);
  await prisma.user.create({
    data: {
      email, name: name!.trim(), passwordHash: await hashPassword(password),
      roles: { create: [{ roleId: role.id }] }, notificationPreference: { create: {} },
    },
  });
  console.log(`✔ Administrator ${email} created.`);
}

main()
  .catch((e) => { console.error(e instanceof z.ZodError ? e.issues.map((i) => i.message).join(', ') : e.message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
