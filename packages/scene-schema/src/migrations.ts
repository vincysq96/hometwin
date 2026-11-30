/**
 * Schema migration registry. Documents are always migrated to CURRENT_SCHEMA_VERSION on read,
 * one step at a time. Each step is a pure function from version N to N+1.
 * Mirrored in Python (hometwin_scene_schema.migrations).
 */
export const CURRENT_SCHEMA_VERSION = 2;

export type Migration = (doc: Record<string, unknown>) => Record<string, unknown>;

export class SchemaVersionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SchemaVersionError';
  }
}

type Doc = Record<string, unknown>;

function roomV1toV2(room: Doc): Doc {
  const { ceilingHeight, ...rest } = room;
  const h = typeof ceilingHeight === 'number' ? ceilingHeight : 2.7;
  return {
    ...rest,
    ceiling: { planes: [{ a: 0, b: 0, c: h }], preset: { kind: 'flat', height: h } },
  };
}

function geometryV1toV2(geometry: Doc): Doc {
  const floors = Array.isArray(geometry['floors']) ? (geometry['floors'] as Doc[]) : [];
  return {
    ...geometry,
    schemaVersion: 2,
    floors: floors.map((f) => ({
      ...f,
      rooms: Array.isArray(f['rooms']) ? (f['rooms'] as Doc[]).map(roomV1toV2) : f['rooms'],
    })),
  };
}

/**
 * v1 → v2 (M6, ADR 0017): a room's single `ceilingHeight` becomes a flat ceiling plane (lossless);
 * variant layouts only change version. Accepts a full scene, a geometry or a variant document.
 */
export function migrateV1toV2(doc: Doc): Doc {
  if ('geometry' in doc || 'variant' in doc) {
    return {
      ...doc,
      schemaVersion: 2,
      ...(doc['geometry'] ? { geometry: geometryV1toV2(doc['geometry'] as Doc) } : {}),
      ...(doc['variant'] ? { variant: { ...(doc['variant'] as Doc), schemaVersion: 2 } } : {}),
    };
  }
  if ('floors' in doc) return geometryV1toV2(doc);
  return { ...doc, schemaVersion: 2 };
}

/** Steps keyed by the version they upgrade FROM. */
export const DEFAULT_MIGRATIONS: Readonly<Record<number, Migration>> = Object.freeze({
  1: migrateV1toV2,
});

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
