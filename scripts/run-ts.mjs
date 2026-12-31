import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const targetRel = process.argv[2];
if (!targetRel) {
  console.error('Usage: node scripts/run-ts.mjs <path-to-ts-script> [...args]');
  process.exit(1);
}

const targetAbs = path.resolve(ROOT, targetRel);
const server = await createServer({
  root: ROOT,
  logLevel: 'error',
  server: { middlewareMode: true },
  appType: 'custom',
});

try {
  const mod = await server.ssrLoadModule(targetAbs);
  if (typeof mod.main === 'function') {
    await mod.main(process.argv.slice(3));
  }
} finally {
  await server.close();
}
