/**
 * Schema migration registry. Documents are always migrated to CURRENT_SCHEMA_VERSION on read,
 * one step at a time. Each step is a pure function from version N to N+1.
 * Mirrored in Python (hometwin_scene_schema.migrations).
 */
export const CURRENT_SCHEMA_VERSION = 1;

export type Migration = (doc: Record<string, unknown>) => Record<string, unknown>;

export class SchemaVersionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SchemaVersionError';
  }
}

/** Steps keyed by the version they upgrade FROM. Empty while only v1 exists. */
export const DEFAULT_MIGRATIONS: Readonly<Record<number, Migration>> = Object.freeze({});

export function migrateToLatest(
  input: unknown,
  migrations: Readonly<Record<number, Migration>> = DEFAULT_MIGRATIONS,
  target: number = CURRENT_SCHEMA_VERSION,
): Record<string, unknown> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new SchemaVersionError('Document must be a JSON object');
  }
  let doc: Record<string, unknown> = { ...(input as Record<string, unknown>) };
  const initial: unknown = doc['schemaVersion'];
  if (typeof initial !== 'number' || !Number.isInteger(initial) || initial < 1) {
    throw new SchemaVersionError('Document has no valid integer "schemaVersion"');
  }
  if (initial > target) {
    throw new SchemaVersionError(
      `Document schemaVersion ${initial} is newer than supported version ${target}`,
    );
  }
  for (let version = initial; version < target; version++) {
    const step = migrations[version];
    if (!step) {
      throw new SchemaVersionError(`No migration registered from schemaVersion ${version}`);
    }
    doc = step(doc);
    const next: unknown = doc['schemaVersion'];
    if (next !== version + 1) {
      throw new SchemaVersionError(
        `Migration from ${version} must produce schemaVersion ${version + 1}, got ${String(next)}`,
      );
    }
  }
  return doc;
}
