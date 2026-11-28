import type { ErrorObject, ValidateFunction } from 'ajv';
import type { HomeGeometry, HomeScene, VariantLayout } from './generated/types.v1';
import {
  validateHomeGeometry,
  validateHomeScene,
  validateVariantLayout,
} from './generated/validators.v1.js';
import { checkGeometryIntegrity, checkVariantIntegrity, type IntegrityIssue } from './integrity';
import { migrateToLatest } from './migrations';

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

/** Structural + semantic validation of a geometry document (already at latest version). */
export function validateGeometry(doc: unknown): ValidationResult<HomeGeometry> {
  const res = run<HomeGeometry>(validateHomeGeometry, doc);
  if (!res.ok) return res;
  const issues = fromIntegrity(checkGeometryIntegrity(res.value));
  return issues.length ? { ok: false, issues } : res;
}

/** Structural validation of a variant; pass the geometry to also check references. */
export function validateVariant(
  doc: unknown,
  geometry?: HomeGeometry,
): ValidationResult<VariantLayout> {
  const res = run<VariantLayout>(validateVariantLayout, doc);
  if (!res.ok || !geometry) return res;
  const issues = fromIntegrity(checkVariantIntegrity(geometry, res.value));
  return issues.length ? { ok: false, issues } : res;
}

/** Full scene validation (used for import/export and tests). */
export function validateScene(doc: unknown): ValidationResult<HomeScene> {
  const res = run<HomeScene>(validateHomeScene, doc);
  if (!res.ok) return res;
  const issues = [
    ...fromIntegrity(checkGeometryIntegrity(res.value.geometry), '/geometry'),
    ...fromIntegrity(checkVariantIntegrity(res.value.geometry, res.value.variant), '/variant'),
  ];
  return issues.length ? { ok: false, issues } : res;
}

/** Migrates an untrusted scene document to the latest version, then validates it. */
export function parseScene(doc: unknown): ValidationResult<HomeScene> {
  return validateScene(migrateToLatest(doc));
}
