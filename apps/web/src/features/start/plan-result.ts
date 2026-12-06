import type { ModelReading, Seg, SketchInput } from '@hometwin/editor-core';

/** The worker's reading of a drawing (job result `kind: "plan"`), validated. */
export interface PlanReading {
  sheet: { width: number; height: number };
  paperFound: boolean;
  input: SketchInput;
  warnings: string[];
  /** 'used' | 'off' | a stable failure code ('refused', 'busy', 'unreachable', ...). */
  modelStatus: string;
}

const num = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

const LIMIT = 100_000;

function point(v: unknown): { x: number; z: number } | undefined {
  const p = v as Record<string, unknown> | null;
  if (!p || !num(p['x'], -LIMIT, LIMIT) || !num(p['z'], -LIMIT, LIMIT)) return undefined;
  return { x: p['x'], z: p['z'] };
}

function list(v: unknown, max: number): unknown[] {
  return Array.isArray(v) ? v.slice(0, max) : [];
}

function modelReading(v: unknown): ModelReading | undefined {
  const m = v as Record<string, unknown> | null;
  if (!m || typeof m !== 'object') return undefined;
  const rooms: ModelReading['rooms'] = [];
  for (const r of list(m['rooms'], 200)) {
    const room = r as Record<string, unknown>;
    const outline = list(room['outline'], 200).map(point);
    if (outline.length < 3 || outline.some((p) => !p)) continue;
    const name = typeof room['name'] === 'string' ? room['name'].trim().slice(0, 120) : '';
    rooms.push({ ...(name ? { name } : {}), outline: outline as { x: number; z: number }[] });
  }
  const dimensions: ModelReading['dimensions'] = [];
  for (const d of list(m['dimensions'], 200)) {
    const dim = d as Record<string, unknown>;
    const a = point(dim['a']);
    const b = point(dim['b']);
    if (a && b && num(dim['metres'], 0.3, 60)) dimensions.push({ metres: dim['metres'], a, b });
  }
  const openings: ModelReading['openings'] = [];
  for (const o of list(m['openings'], 400)) {
    const op = o as Record<string, unknown>;
    const at = point(op['at']);
    const kind = op['kind'];
    if (at && (kind === 'door' || kind === 'window' || kind === 'passage')) {
      openings.push({ kind, at });
    }
  }
  return { rooms, dimensions, openings };
}

/** Never trust the network: anything malformed throws, odd entries are dropped. */
export function readPlanResult(result: unknown): PlanReading {
  const r = result as Record<string, unknown> | null;
  const sheet = r?.['sheet'] as Record<string, unknown> | undefined;
  if (
    !r ||
    r['kind'] !== 'plan' ||
    !sheet ||
    !num(sheet['width'], 1, LIMIT) ||
    !num(sheet['height'], 1, LIMIT) ||
    !Array.isArray(r['segments'])
  ) {
    throw new Error('Invalid drawing reading');
  }
  const segments: Seg[] = [];
  for (const s of list(r['segments'], 5000)) {
    if (!Array.isArray(s) || s.length !== 4 || !s.every((v) => num(v, -LIMIT, LIMIT))) {
      throw new Error('Invalid stroke in drawing reading');
    }
    const [x1, y1, x2, y2] = s as [number, number, number, number];
    segments.push({ a: { x: x1, z: y1 }, b: { x: x2, z: y2 } });
  }
  const model = modelReading(r['model']);
  return {
    sheet: { width: sheet['width'], height: sheet['height'] },
    paperFound: r['paperFound'] === true,
    input: { segments, ...(model ? { model } : {}) },
    warnings: list(r['warnings'], 20).filter((w): w is string => typeof w === 'string'),
    modelStatus: typeof r['modelStatus'] === 'string' ? r['modelStatus'] : 'off',
  };
}
