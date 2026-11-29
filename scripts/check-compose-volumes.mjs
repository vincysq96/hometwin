// The dev web container bind-mounts the repo; every pnpm workspace package must have its
// node_modules on a named volume, otherwise the container's Linux install overwrites the host's.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const compose = readFileSync('compose.yaml', 'utf8');
const dirs = ['apps/web', ...readdirSync('packages').map((d) => `packages/${d}`)].filter((d) =>
  existsSync(join(d, 'package.json')),
);
const missing = dirs.filter((d) => !compose.includes(`:/repo/${d}/node_modules`));
if (missing.length) {
  console.error(`compose.yaml: add node_modules volumes for: ${missing.join(', ')}`);
  process.exitCode = 1;
} else {
  console.log(`compose volumes cover all ${dirs.length} workspace packages`);
}
