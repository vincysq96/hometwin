import type { Opening, Room, RoomType, Wall } from '@hometwin/scene-schema';
import { flatCeiling } from './ceiling';
import { CommandError, mapFloor, OPENING_DEFAULTS, type Command } from './commands';
import {
  bounds,
  centroid,
  distance,
  length,
  mm,
  pointInPolygon,
  polygonArea,
  projectOnSegment,
  sub,
  type P2,
} from './geometry';
import { normaliseOutline, outlineProblem } from './shape-commands';
import { buildGraph, dropCollinear, toFrame, type Frame, type Seg } from './sketch-graph';
import { roomTypeFromName } from './text-parser';

/**
 * Reading a floor-plan drawing (M8, ADR 0020): strokes, optional text labels and an optional
 * reading by a vision model become a proposal of rooms, walls and openings in drawing units,
 * with the questions the user must answer before it becomes a plan. Pure and deterministic.
 */

/** A text found on the drawing (OCR, the model, or typed by the user on the drawing). */
export interface SketchLabel {
  text: string;
  at: P2;
}

/** What an optional vision model read on the same picture, in drawing units. */
export interface ModelReading {
  rooms: { name?: string; outline: P2[] }[];
  /** A measurement written on the drawing and the two points it spans. */
  dimensions: { metres: number; a: P2; b: P2 }[];
  openings: { kind: Opening['kind']; at: P2; width?: number }[];
}

export interface SketchInput {
  segments: Seg[];
  labels?: SketchLabel[];
  model?: ModelReading;
}

export type ProposalSource = 'lines' | 'model';

export interface ProposedRoom {
  id: string;
  outline: P2[];
  name: string;
  type: RoomType;
  /** False while the name is our placeholder ("Room 2"). */
  named: boolean;
  source: ProposalSource;
  confidence: number;
}

export interface ProposedWall {
  id: string;
  a: P2;
  b: P2;
  exterior: boolean;
}

export interface ProposedOpening {
  id: string;
  /** Where it is on the drawing (straightened frame); wall and distance follow from it. */
  pos: P2;
  wallId: string;
  /** Centre of the opening, distance from the wall's `a` end (drawing units). */
  at: number;
  /** Width in drawing units, when the drawing shows it (a break in the line). */
  width?: number;
  kind: Opening['kind'];
  /** True once the model saw it or the user confirmed it. */
  confirmed: boolean;
  source: 'gap' | 'model';
}

export interface SketchScale {
  metresPerUnit: number;
  source: 'label' | 'model' | 'user' | 'assumed';
}

export type SketchQuestion =
  | { kind: 'scale'; wallId: string }
  | { kind: 'opening'; openingId: string }
  | { kind: 'room-name'; roomId: string }
  | { kind: 'room-check'; roomId: string };

export type SketchAnswer =
  | { kind: 'scale'; wallId: string; metres: number }
  | { kind: 'opening'; openingId: string; value: Opening['kind'] | 'none' }
  | { kind: 'room-name'; roomId: string; name: string }
  | { kind: 'room-check'; roomId: string; keep: boolean };

export interface SketchProposal {
  frame: Frame;
  rooms: ProposedRoom[];
  walls: ProposedWall[];
  openings: ProposedOpening[];
  scale: SketchScale;
  questions: SketchQuestion[];
  /** Stable codes; the UI words them. */
  warnings: SketchWarning[];
}

export type SketchWarning = 'no-rooms' | 'scale-disagrees' | 'model-only-rooms';

/** Typical room when nothing says how big the drawing is: the scale is then asked. */
const ASSUMED_ROOM_AREA = 14;
const MODEL_ROOM_CONFIDENCE = 0.5;
const LINE_ROOM_CONFIDENCE = 0.8;
const SCALE_SPREAD = 0.15;

// ── labels ─────────────────────────────────────────────────────────────────────────────────

export type LabelMeaning =
  | { kind: 'length'; metres: number }
  | { kind: 'size'; a: number; b: number }
  | { kind: 'area' }
  | { kind: 'name'; text: string };

const NUM = String.raw`(\d+(?:[.,]\d+)?)`;
const toM = (n: string, unit: string | undefined): number => {
  const v = Number(n.replace(',', '.'));
  if (unit === 'cm') return v / 100;
  if (unit === 'mm') return v / 1000;
  if (unit) return v;
  // No unit: "4,20" or "4.2" are metres, "420" is centimetres.
  return /[.,]/.test(n) || v < 30 ? v : v / 100;
};

/** What a label on a plan says: a length, a room size, an area or a room name. */
export function readLabel(raw: string): LabelMeaning {
  const t = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  if (new RegExp(String.raw`^${NUM}\s*(m²|m2|mq|sqm)$`).test(t)) return { kind: 'area' };
  const size = new RegExp(String.raw`^${NUM}\s*(cm|mm|m)?\s*[x×*]\s*${NUM}\s*(cm|mm|m)?$`).exec(t);
  if (size?.[1] && size[3]) {
    const unit = size[4] ?? size[2];
    return { kind: 'size', a: toM(size[1], unit), b: toM(size[3], unit) };
  }
  const len = new RegExp(String.raw`^${NUM}\s*(cm|mm|m|metri|meters?)?$`).exec(t);
  if (len?.[1]) {
    const unit = len[2]?.startsWith('met') ? 'm' : len[2];
    const metres = toM(len[1], unit);
    if (metres >= 0.3 && metres <= 60) return { kind: 'length', metres };
  }
  return { kind: 'name', text: raw.trim() };
}

// ── helpers ────────────────────────────────────────────────────────────────────────────────

function edgesOf(poly: readonly P2[]): Seg[] {
  return poly.map((a, i) => ({ a, b: poly[(i + 1) % poly.length] as P2 }));
}

const median = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
};

const keyOf = (p: P2): string => `${p.x.toFixed(3)},${p.z.toFixed(3)}`;

/** Splits every room edge at the corners of other rooms lying on it, then keeps one wall per
 *  piece: pieces seen by one room are exterior. */
function wallsFromRooms(rooms: readonly ProposedRoom[], loose: readonly Seg[], tol: number) {
  const corners = rooms.flatMap((r) => r.outline);
  const pieces = new Map<string, { a: P2; b: P2; count: number }>();
  for (const r of rooms) {
    for (const e of edgesOf(r.outline)) {
      const len = distance(e.a, e.b);
      const cuts = corners
        .map((c) => ({ c, p: projectOnSegment(c, { start: e.a, end: e.b }) }))
        .filter(({ p }) => p.distance <= tol * 0.25 && p.t > 1e-6 && p.t < 1 - 1e-6)
        .map(({ p }) => p.t)
        .sort((x, y) => x - y);
      const ts = [0, ...cuts, 1];
      for (let i = 0; i + 1 < ts.length; i++) {
        const t0 = ts[i] as number;
        const t1 = ts[i + 1] as number;
        if ((t1 - t0) * len < tol * 0.25) continue;
        const a = { x: e.a.x + (e.b.x - e.a.x) * t0, z: e.a.z + (e.b.z - e.a.z) * t0 };
        const b = { x: e.a.x + (e.b.x - e.a.x) * t1, z: e.a.z + (e.b.z - e.a.z) * t1 };
        const [ka, kb] = [keyOf(a), keyOf(b)];
        const key = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
        const seen = pieces.get(key);
        if (seen) seen.count += 1;
        else pieces.set(key, { a, b, count: 1 });
      }
    }
  }
  const walls: ProposedWall[] = [...pieces.values()].map((p, i) => ({
    id: `w${String(i + 1)}`,
    a: p.a,
    b: p.b,
    exterior: p.count === 1,
  }));
  loose.forEach((s, i) =>
    walls.push({ id: `wl${String(i + 1)}`, a: s.a, b: s.b, exterior: false }),
  );
  return walls;
}

/** Joins touching collinear axis walls into straight runs. */
function straightRuns(walls: readonly { a: P2; b: P2 }[]): Seg[] {
  const groups = new Map<string, [number, number][]>();
  const other: Seg[] = [];
  for (const w of walls) {
    if (Math.abs(w.a.z - w.b.z) < 1e-6) {
      const k = `h${w.a.z.toFixed(3)}`;
      groups.set(k, [...(groups.get(k) ?? []), [Math.min(w.a.x, w.b.x), Math.max(w.a.x, w.b.x)]]);
    } else if (Math.abs(w.a.x - w.b.x) < 1e-6) {
      const k = `v${w.a.x.toFixed(3)}`;
      groups.set(k, [...(groups.get(k) ?? []), [Math.min(w.a.z, w.b.z), Math.max(w.a.z, w.b.z)]]);
    } else other.push({ a: w.a, b: w.b });
  }
  for (const [k, spans] of groups) {
    const c = Number(k.slice(1));
    spans.sort((x, y) => x[0] - y[0]);
    let [u0, u1] = spans[0] as [number, number];
    const push = () =>
      other.push(
        k.startsWith('h')
          ? { a: { x: u0, z: c }, b: { x: u1, z: c } }
          : { a: { x: c, z: u0 }, b: { x: c, z: u1 } },
      );
    for (const [s0, s1] of spans.slice(1)) {
      if (s0 <= u1 + 1e-6) u1 = Math.max(u1, s1);
      else {
        push();
        [u0, u1] = [s0, s1];
      }
    }
    push();
  }
  return other;
}

function nearestWall(walls: readonly ProposedWall[], p: P2, reach: number) {
  let best: { wall: ProposedWall; at: number; d: number } | undefined;
  for (const w of walls) {
    const pr = projectOnSegment(p, { start: w.a, end: w.b });
    if (pr.distance <= reach && (!best || pr.distance < best.d)) {
      best = { wall: w, at: pr.t * distance(w.a, w.b), d: pr.distance };
    }
  }
  return best;
}

/** A model room matches a found room when each one's centre lies in the other. */
function sameRoom(a: readonly P2[], b: readonly P2[]): boolean {
  return pointInPolygon(centroid(a), b) && pointInPolygon(centroid(b), a);
}

/** Model outlines to the straightened frame, nearly-straight sides made straight, corners
 *  snapped to the found ones nearby. */
function straightenOutline(poly: readonly P2[], frame: Frame, snap: readonly P2[], tol: number) {
  const pts = poly.map((p) => {
    const q = toFrame(p, frame);
    const near = snap.find((s) => distance(s, q) <= tol * 2);
    return near ?? q;
  });
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i] as P2;
    const j = (i + 1) % pts.length;
    const b = pts[j] as P2;
    if (Math.abs(a.z - b.z) <= tol && Math.abs(a.x - b.x) > tol) pts[j] = { ...b, z: a.z };
    else if (Math.abs(a.x - b.x) <= tol && Math.abs(a.z - b.z) > tol) pts[j] = { ...b, x: a.x };
  }
  return dropCollinear(pts);
}

function longestExterior(walls: readonly ProposedWall[]): ProposedWall | undefined {
  return [...walls]
    .filter((w) => w.exterior)
    .sort((p, q) => distance(q.a, q.b) - distance(p.a, p.b))[0];
}

// ── interpretation ─────────────────────────────────────────────────────────────────────────

export interface InterpretOptions {
  /** Size of the drawing; defaults to the strokes' extent. Tolerances scale with it. */
  diagonal?: number;
  /** Name for the n-th room the drawing leaves unnamed (default `Room n`); the UI localises it. */
  unnamed?: (n: number) => string;
}

export function interpretSketch(input: SketchInput, opts: InterpretOptions = {}): SketchProposal {
  const pts = [
    ...input.segments.flatMap((s) => [s.a, s.b]),
    ...(input.model?.rooms.flatMap((r) => r.outline) ?? []),
  ];
  const b = bounds(pts);
  const diag = opts.diagonal ?? (b ? Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ) : 1);
  const tol = Math.max(diag * 0.015, 1e-3);
  const graph = buildGraph(input.segments, {
    tol,
    gapMax: diag * 0.16,
    // A door is at least ~0.6 m, about 4 % of a small flat's diagonal: shorter breaks are the
    // pen lifting or the line reader losing a wobbly stroke.
    mergeGap: diag * 0.03,
    extendMax: diag * 0.08,
    // The smallest room drawn (a 1.6 m closet) is well over 7 % of the diagonal on each side.
    minArea: (diag * 0.07) ** 2,
  });
  const frame = graph.frame;

  // Rooms: closed areas of the drawing, then rooms only the model saw.
  const rooms: ProposedRoom[] = graph.faces.map((outline, i) => ({
    id: `r${String(i + 1)}`,
    outline,
    name: '',
    type: 'other',
    named: false,
    source: 'lines',
    confidence: LINE_ROOM_CONFIDENCE,
  }));
  const warnings: SketchWarning[] = [];
  for (const mr of input.model?.rooms ?? []) {
    const outline = straightenOutline(mr.outline, frame, graph.nodes, tol);
    if (outline.length < 3 || polygonArea(outline) < (diag * 0.04) ** 2) continue;
    const match = rooms.find((r) => sameRoom(r.outline, outline));
    if (match) {
      match.confidence = Math.min(1, match.confidence + 0.15);
      if (mr.name && !match.named) {
        match.name = mr.name;
        match.named = true;
      }
    } else if (!rooms.some((r) => pointInPolygon(centroid(outline), r.outline))) {
      rooms.push({
        id: `r${String(rooms.length + 1)}`,
        outline,
        name: mr.name ?? '',
        type: 'other',
        named: Boolean(mr.name),
        source: 'model',
        confidence: MODEL_ROOM_CONFIDENCE,
      });
    }
  }
  if (rooms.some((r) => r.source === 'model')) warnings.push('model-only-rooms');

  // Labels: names inside rooms, sizes and lengths for the scale.
  const scales: number[] = [];
  for (const label of input.labels ?? []) {
    const at = toFrame(label.at, frame);
    const meaning = readLabel(label.text);
    const inside = rooms.find((r) => pointInPolygon(at, r.outline));
    if (meaning.kind === 'name') {
      if (inside && !inside.named) {
        inside.name = meaning.text;
        inside.named = true;
      }
    } else if (meaning.kind === 'size' && inside) {
      const bb = bounds(inside.outline);
      if (bb) {
        const sides = [bb.maxX - bb.minX, bb.maxZ - bb.minZ].sort((x, y) => y - x);
        const metres = [meaning.a, meaning.b].sort((x, y) => y - x);
        scales.push((metres[0] as number) / (sides[0] as number));
        scales.push((metres[1] as number) / (sides[1] as number));
      }
    } else if (meaning.kind === 'length') {
      // Inside a room: the room side it is written next to. Outside: the whole straight run of
      // outside wall it is written along (a facade is often measured end to end).
      const lines = inside
        ? edgesOf(inside.outline)
        : straightRuns(wallsFromRooms(rooms, [], tol).filter((w) => w.exterior));
      let best: { len: number; d: number } | undefined;
      for (const e of lines) {
        const pr = projectOnSegment(at, { start: e.a, end: e.b });
        if (pr.t <= 0 || pr.t >= 1) continue;
        if (!best || pr.distance < best.d) best = { len: distance(e.a, e.b), d: pr.distance };
      }
      if (best && best.d <= diag * 0.1) scales.push(meaning.metres / best.len);
    }
  }
  const labelScales = scales.length;
  for (const d of input.model?.dimensions ?? []) {
    const len = distance(d.a, d.b);
    if (len > tol && d.metres > 0) scales.push(d.metres / len);
  }

  // Names → room types; placeholders for the rest.
  let unnamed = 0;
  for (const r of rooms) {
    if (r.named) {
      const known = roomTypeFromName(r.name);
      if (known) r.type = known.type;
    } else {
      unnamed += 1;
      r.name = opts.unnamed ? opts.unnamed(unnamed) : `Room ${String(unnamed)}`;
    }
  }

  const walls = wallsFromRooms(rooms, graph.loose, tol);

  // Scale: the measurements on the drawing agree, or we ask.
  let scale: SketchScale;
  const questions: SketchQuestion[] = [];
  const longest = longestExterior(walls) ?? walls[0];
  if (scales.length) {
    const m = median(scales);
    const spread = Math.max(...scales.map((s) => Math.abs(s - m) / m));
    scale = { metresPerUnit: m, source: labelScales === scales.length ? 'label' : 'model' };
    if (spread > SCALE_SPREAD) {
      warnings.push('scale-disagrees');
      if (longest) questions.push({ kind: 'scale', wallId: longest.id });
    }
  } else {
    const typical = rooms.length ? median(rooms.map((r) => polygonArea(r.outline))) : diag * diag;
    scale = { metresPerUnit: Math.sqrt(ASSUMED_ROOM_AREA / typical), source: 'assumed' };
    if (longest) questions.push({ kind: 'scale', wallId: longest.id });
  }

  // Openings: breaks in the lines, and what the model saw.
  const openings: ProposedOpening[] = [];
  for (const g of graph.gaps) {
    const w = nearestWall(walls, g.at, tol);
    if (!w) continue;
    const metres = g.width * scale.metresPerUnit;
    openings.push({
      id: `o${String(openings.length + 1)}`,
      pos: g.at,
      wallId: w.wall.id,
      at: w.at,
      width: g.width,
      kind: metres > 1.3 ? 'passage' : 'door',
      confirmed: false,
      source: 'gap',
    });
  }
  for (const mo of input.model?.openings ?? []) {
    const at = toFrame(mo.at, frame);
    const w = nearestWall(walls, at, tol * 2);
    if (!w) continue;
    const near = openings.find(
      (o) =>
        o.wallId === w.wall.id && Math.abs(o.at - w.at) <= Math.max(tol * 2, (o.width ?? 0) / 2),
    );
    if (near) {
      near.kind = mo.kind;
      near.confirmed = true;
    } else {
      openings.push({
        id: `o${String(openings.length + 1)}`,
        pos: at,
        wallId: w.wall.id,
        at: w.at,
        ...(mo.width ? { width: mo.width } : {}),
        kind: mo.kind,
        confirmed: true,
        source: 'model',
      });
    }
  }

  if (!rooms.length) warnings.push('no-rooms');
  for (const o of openings) if (!o.confirmed) questions.push({ kind: 'opening', openingId: o.id });
  for (const r of rooms)
    if (r.source === 'model') questions.push({ kind: 'room-check', roomId: r.id });
  for (const r of rooms) if (!r.named) questions.push({ kind: 'room-name', roomId: r.id });

  return { frame, rooms, walls, openings, scale, questions, warnings };
}

// ── answers ────────────────────────────────────────────────────────────────────────────────

const sameQuestion = (q: SketchQuestion, a: SketchAnswer): boolean => {
  switch (q.kind) {
    case 'scale':
      return a.kind === 'scale';
    case 'opening':
      return a.kind === 'opening' && a.openingId === q.openingId;
    case 'room-name':
      return a.kind === 'room-name' && a.roomId === q.roomId;
    case 'room-check':
      return a.kind === 'room-check' && a.roomId === q.roomId;
  }
};

/** Applies one answer; the question goes away. Unknown ids are ignored. */
export function answerSketch(p: SketchProposal, a: SketchAnswer): SketchProposal {
  let next: SketchProposal = { ...p, questions: p.questions.filter((q) => !sameQuestion(q, a)) };
  switch (a.kind) {
    case 'scale': {
      const w = p.walls.find((x) => x.id === a.wallId);
      const len = w ? distance(w.a, w.b) : 0;
      if (len > 0 && a.metres > 0) {
        next = { ...next, scale: { metresPerUnit: a.metres / len, source: 'user' } };
      }
      break;
    }
    case 'opening': {
      const value = a.value;
      next = {
        ...next,
        openings:
          value === 'none'
            ? p.openings.filter((o) => o.id !== a.openingId)
            : p.openings.map((o) =>
                o.id === a.openingId ? { ...o, kind: value, confirmed: true } : o,
              ),
      };
      break;
    }
    case 'room-name': {
      const name = a.name.trim().slice(0, 120);
      if (!name) return p;
      const type = roomTypeFromName(name)?.type ?? 'other';
      next = {
        ...next,
        rooms: p.rooms.map((r) => (r.id === a.roomId ? { ...r, name, type, named: true } : r)),
      };
      break;
    }
    case 'room-check':
      if (a.keep) {
        next = {
          ...next,
          rooms: p.rooms.map((r) =>
            r.id === a.roomId ? { ...r, confidence: LINE_ROOM_CONFIDENCE } : r,
          ),
        };
      } else {
        // Rebuild the walls without that room; openings follow their position.
        const rooms = p.rooms.filter((r) => r.id !== a.roomId);
        const loose = p.walls.filter((w) => w.id.startsWith('wl'));
        const walls = wallsFromRooms(rooms, loose, 1e-3);
        const reach = Math.max(...walls.map((w) => distance(w.a, w.b)), 1) * 0.02;
        const openings = p.openings.flatMap((o) => {
          const w = nearestWall(walls, o.pos, reach);
          return w ? [{ ...o, wallId: w.wall.id, at: w.at }] : [];
        });
        const longest = longestExterior(walls) ?? walls[0];
        next = {
          ...next,
          rooms,
          walls,
          openings,
          questions: next.questions.flatMap((q): SketchQuestion[] => {
            if (q.kind === 'room-name' && q.roomId === a.roomId) return [];
            if (q.kind === 'opening' && !openings.some((o) => o.id === q.openingId)) return [];
            if (q.kind === 'scale') return longest ? [{ kind: 'scale', wallId: longest.id }] : [];
            return [q];
          }),
        };
      }
      break;
  }
  return next;
}

// ── to the plan ────────────────────────────────────────────────────────────────────────────

export interface SketchBuildOptions {
  floorId: string;
  /** Ceiling height of every room (m). */
  height?: number;
  exteriorThickness?: number;
  interiorThickness?: number;
}

/** Metres in plan coordinates, the drawing's top-left corner at the origin. */
export function sketchToPlan(p: SketchProposal): (q: P2) => P2 {
  const b = bounds(p.rooms.flatMap((r) => r.outline)) ?? { minX: 0, minZ: 0, maxX: 0, maxZ: 0 };
  const k = p.scale.metresPerUnit;
  return (q) => ({ x: mm((q.x - b.minX) * k), z: mm((q.z - b.minZ) * k) });
}

/** One undoable command adding the confirmed proposal to a floor. */
export function sketchCommand(p: SketchProposal, opts: SketchBuildOptions): Command {
  const height = mm(opts.height ?? 2.7);
  const ext = opts.exteriorThickness ?? 0.3;
  const int = opts.interiorThickness ?? 0.1;
  return {
    label:
      p.rooms.length === 1
        ? 'Add room from drawing'
        : `Add ${String(p.rooms.length)} rooms from drawing`,
    run(scene, { ids }) {
      if (!p.rooms.length) throw new CommandError('The drawing has no rooms yet');
      const plan = sketchToPlan(p);
      const reviewed = (confidence: number) => ({
        source: 'ai' as const,
        confidence: Math.round(confidence * 100) / 100,
        reviewed: true,
      });
      const rooms: Room[] = p.rooms.map((r) => {
        const outline = normaliseOutline(r.outline.map(plan));
        const problem = outlineProblem(outline);
        if (problem) throw new CommandError(`${r.name}: ${problem}`);
        return {
          id: ids(),
          name: r.name,
          type: r.type,
          outline: outline as Room['outline'],
          ceiling: flatCeiling(height),
          provenance: reviewed(r.confidence),
        };
      });
      const wallIds = new Map<string, string>();
      const walls: Wall[] = p.walls
        .map((w) => ({ w, a: plan(w.a), b: plan(w.b) }))
        .filter(({ a, b }) => distance(a, b) >= 0.05)
        .map(({ w, a, b }) => {
          const id = ids();
          wallIds.set(w.id, id);
          return {
            id,
            start: a,
            end: b,
            thickness: w.exterior ? ext : int,
            height,
            provenance: reviewed(0.8),
          };
        });
      const openings: Opening[] = p.openings.flatMap((o) => {
        const w = p.walls.find((x) => x.id === o.wallId);
        const wallId = wallIds.get(o.wallId);
        if (!w || !wallId) return [];
        const len = length(sub(plan(w.b), plan(w.a)));
        const d = OPENING_DEFAULTS[o.kind];
        const measured = o.width !== undefined ? o.width * p.scale.metresPerUnit : d.width;
        const width = mm(Math.min(Math.max(measured, 0.6), 2.4, len - 0.1));
        if (width < 0.5) return [];
        const centre = o.at * p.scale.metresPerUnit;
        const offset = mm(Math.min(Math.max(centre - width / 2, 0.05), len - width - 0.05));
        return [
          {
            id: ids(),
            wallId,
            kind: o.kind,
            offset,
            width,
            height: d.height,
            sillHeight: d.sillHeight,
            provenance: reviewed(o.confirmed ? 0.8 : 0.5),
          },
        ];
      });
      return mapFloor(scene, opts.floorId, (f) => ({
        ...f,
        rooms: [...f.rooms, ...rooms],
        walls: [...f.walls, ...walls],
        openings: [...f.openings, ...openings],
      }));
    },
  };
}

/** Width and depth of the proposal in metres (for the review screen). */
export function sketchSize(p: SketchProposal): { width: number; depth: number } {
  const b = bounds(p.rooms.flatMap((r) => r.outline));
  if (!b) return { width: 0, depth: 0 };
  return {
    width: mm((b.maxX - b.minX) * p.scale.metresPerUnit),
    depth: mm((b.maxZ - b.minZ) * p.scale.metresPerUnit),
  };
}

/** Floor area of a proposed room in m². */
export const sketchRoomArea = (p: SketchProposal, r: ProposedRoom): number =>
  Math.round(polygonArea(r.outline) * p.scale.metresPerUnit ** 2 * 10) / 10;
