import type { ErrorObject, ValidateFunction } from 'ajv';
import type { HomeGeometry, HomeScene, VariantLayout } from './generated/types.v2';
import {
  validateHomeGeometry,
  validateHomeScene,
  validateVariantLayout,
} from './generated/validators.v2.js';
import { checkGeometryIntegrity, checkVariantIntegrity, type IntegrityIssue } from './integrity';
import { migrateToLatest, SchemaVersionError } from './migrations';

export interface ValidationIssue {
  path: string;
  message: string;
  code: string;
}

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; issues: ValidationIssue[] };

function fromAjv(errors: ErrorObject[] | null | undefined): ValidationIssue[] {
  return (errors ?? []).map((e) => ({
    path: e.instancePath || '/',
    message: e.message ?? 'invalid',
    code: `schema/${e.keyword}`,
  }));
}

function fromIntegrity(issues: IntegrityIssue[], prefix = ''): ValidationIssue[] {
  return issues.map((i) => ({
    path: `${prefix}${i.path}`,
    message: i.message,
    code: `integrity/${i.code}`,
  }));
}

function run<T>(fn: ValidateFunction, doc: unknown): ValidationResult<T> {
  return fn(doc) ? { ok: true, value: doc as T } : { ok: false, issues: fromAjv(fn.errors) };
}

/** Migrates to the latest schema version; a document that cannot be migrated is invalid. */
function latest(
  doc: unknown,
): { ok: true; doc: unknown } | { ok: false; issues: ValidationIssue[] } {
  try {
    return { ok: true, doc: migrateToLatest(doc) };
  } catch (e) {
    if (e instanceof SchemaVersionError) {
      return {
        ok: false,
        issues: [{ path: '/schemaVersion', message: e.message, code: 'version' }],
      };
    }
    throw e;
  }
}

/** Structural + semantic validation of a geometry document (older versions are migrated first). */
export function validateGeometry(input: unknown): ValidationResult<HomeGeometry> {
  const migrated = latest(input);
  if (!migrated.ok) return migrated;
  const doc = migrated.doc;
  const res = run<HomeGeometry>(validateHomeGeometry, doc);
  if (!res.ok) return res;
  const issues = fromIntegrity(checkGeometryIntegrity(res.value));
  return issues.length ? { ok: false, issues } : res;
}

/** Structural validation of a variant; pass the geometry to also check references. */
export function validateVariant(
  input: unknown,
  geometry?: HomeGeometry,
): ValidationResult<VariantLayout> {
  const migrated = latest(input);
  if (!migrated.ok) return migrated;
  const res = run<VariantLayout>(validateVariantLayout, migrated.doc);
  if (!res.ok || !geometry) return res;
  const issues = fromIntegrity(checkVariantIntegrity(geometry, res.value));
  return issues.length ? { ok: false, issues } : res;
}

/** Full scene validation (used for import/export and tests). */
export function validateScene(input: unknown): ValidationResult<HomeScene> {
  const migrated = latest(input);
  if (!migrated.ok) return migrated;
  const res = run<HomeScene>(validateHomeScene, migrated.doc);
  if (!res.ok) return res;
  const issues = [
    ...fromIntegrity(checkGeometryIntegrity(res.value.geometry), '/geometry'),
    ...fromIntegrity(checkVariantIntegrity(res.value.geometry, res.value.variant), '/variant'),
  ];
  return issues.length ? { ok: false, issues } : res;
}

/** Migrates an untrusted scene document to the latest version, then validates it. */
export function parseScene(doc: unknown): ValidationResult<HomeScene> {
  return validateScene(doc);
}
