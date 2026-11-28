// Creates .env from .env.example, filling every __GENERATED__ value with a random secret.
// Idempotent: an existing .env is never overwritten.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

if (existsSync('.env')) {
  console.log('.env already exists, leaving it untouched');
  process.exit(0);
}
const out = readFileSync('.env.example', 'utf8').replace(/__GENERATED__/g, () =>
  randomBytes(24).toString('base64url'),
);
writeFileSync('.env', out, { mode: 0o600 });
console.log('created .env with random secrets');
