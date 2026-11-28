import { describe, expect, it } from 'vitest';
import { migrateToLatest, SchemaVersionError, type Migration } from './migrations';

// These tests exercise the migration mechanism with an injected chain; the production
// registry is empty while only schema v1 exists.
const chain: Record<number, Migration> = {
  1: (d) => ({ ...d, schemaVersion: 2, renamed: d['old'] }),
  2: (d) => ({ ...d, schemaVersion: 3 }),
};

describe('migrateToLatest', () => {
  it('returns a copy when already current', () => {
    const doc = { schemaVersion: 1, a: 1 };
    const out = migrateToLatest(doc);
    expect(out).toEqual(doc);
    expect(out).not.toBe(doc);
  });

  it('applies steps in order up to the target', () => {
    expect(migrateToLatest({ schemaVersion: 1, old: 'x' }, chain, 3)).toEqual({
      schemaVersion: 3,
      old: 'x',
      renamed: 'x',
    });
  });

  it.each([null, [], 'str', 3])('rejects non-object input %j', (input) => {
    expect(() => migrateToLatest(input)).toThrow(SchemaVersionError);
  });

  it.each([{}, { schemaVersion: '1' }, { schemaVersion: 0 }, { schemaVersion: 1.5 }])(
    'rejects invalid version %j',
    (doc) => {
      expect(() => migrateToLatest(doc)).toThrow(/schemaVersion/);
    },
  );

  it('rejects documents from the future', () => {
    expect(() => migrateToLatest({ schemaVersion: 2 })).toThrow(/newer/);
  });

  it('fails when a step is missing', () => {
    expect(() => migrateToLatest({ schemaVersion: 1 }, {}, 2)).toThrow(/No migration/);
  });

  it('fails when a step produces the wrong version', () => {
    const bad: Record<number, Migration> = { 1: (d) => ({ ...d, schemaVersion: 5 }) };
    expect(() => migrateToLatest({ schemaVersion: 1 }, bad, 2)).toThrow(/must produce/);
  });
});
