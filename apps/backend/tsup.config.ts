import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/server.ts', 'src/scripts/create-admin.ts'],
  format: ['esm'],
  target: 'node20',
  outDir: 'dist',
  clean: true,
  // The shared workspace package is TypeScript source, so it is bundled in.
  noExternal: ['@ivf/shared'],
});
