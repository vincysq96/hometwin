// Generates TypeScript types and a CSP-safe (no runtime eval) standalone Ajv validator
// from the JSON Schema source of truth. Output is committed; CI checks for drift.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import standaloneCode from 'ajv/dist/standalone/index.js';
import { compile } from 'json-schema-to-typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'src', 'generated');
mkdirSync(outDir, { recursive: true });

const schema = JSON.parse(readFileSync(join(root, 'schema', 'scene.v1.schema.json'), 'utf8'));
const banner =
  '/* eslint-disable */\n// AUTO-GENERATED from schema/scene.v1.schema.json by scripts/codegen.mjs. Do not edit.\n';

// 1. Types
const ts = await compile(schema, 'HomeScene', {
  bannerComment: banner,
  additionalProperties: false,
  unreachableDefinitions: true,
  style: { singleQuote: true, printWidth: 100 },
});
writeFileSync(join(outDir, 'types.v1.ts'), ts);

// 2. Standalone validators (one per entry point)
const ajv = new Ajv2020({
  allErrors: true,
  strict: true,
  code: { source: true, esm: true, lines: true },
});
ajv.addSchema(schema);
const id = schema.$id;
const code = standaloneCode(ajv, {
  validateHomeScene: id,
  validateHomeGeometry: `${id}#/$defs/HomeGeometry`,
  validateVariantLayout: `${id}#/$defs/VariantLayout`,
});
// Ajv's "esm" output still require()s runtime helpers (ajv-validator/ajv#2209), which breaks in
// browsers. Inline the only helper we use and fail loudly if any other require() appears.
const UCS2 =
  'function ucs2length(str) { let length = 0; let pos = 0; let value; while (pos < str.length) { ' +
  'length++; value = str.charCodeAt(pos++); if (value >= 0xd800 && value <= 0xdbff && pos < str.length) ' +
  '{ value = str.charCodeAt(pos); if ((value & 0xfc00) === 0xdc00) pos++; } } return length; }';
const esmCode = code.replace(
  /require\("ajv\/dist\/runtime\/ucs2length"\)\.default/g,
  '(' + UCS2 + ')',
);
if (/\brequire\(/.test(esmCode)) {
  throw new Error(
    'Generated validators still contain require(); extend the inlining in codegen.mjs',
  );
}
writeFileSync(join(outDir, 'validators.v1.js'), banner + esmCode);
writeFileSync(
  join(outDir, 'validators.v1.d.ts'),
  `${banner}import type { ValidateFunction } from 'ajv';
export declare const validateHomeScene: ValidateFunction;
export declare const validateHomeGeometry: ValidateFunction;
export declare const validateVariantLayout: ValidateFunction;
`,
);
console.log('scene-schema: generated types.v1.ts and validators.v1.js');
