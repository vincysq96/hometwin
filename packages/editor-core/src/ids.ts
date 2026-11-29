/** Id factory, injected so tests are deterministic. */
export type IdGenerator = () => string;

export function counterIds(prefix = 'id'): IdGenerator {
  let n = 0;
  return () => `${prefix}-${++n}`;
}

export function randomIds(): IdGenerator {
  return () => crypto.randomUUID();
}
