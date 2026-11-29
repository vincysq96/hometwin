import type { RoomType } from '@hometwin/scene-schema';

/**
 * Rule-based extraction of rooms from free text (Italian and English), e.g.
 * "soggiorno 5x4 m, altezza 2,70, finestra sulla parete nord larga 1,2 m".
 *
 * The text is treated strictly as data: no evaluation, bounded length, and every number is range
 * checked. An optional local LLM extractor (M2) must produce the same `ParsedRoom` shape and is
 * validated the same way.
 */

export type Side = 'north' | 'south' | 'east' | 'west';

export interface ParsedOpening {
  kind: 'door' | 'window';
  side: Side;
  width?: number;
  height?: number;
}

export interface ParsedRoom {
  name: string;
  type: RoomType;
  width: number;
  depth: number;
  height?: number;
  openings: ParsedOpening[];
  /** The clause this room was read from, for display in the review UI. */
  source: string;
}

export interface ParseResult {
  rooms: ParsedRoom[];
  warnings: string[];
}

export const MAX_TEXT_LENGTH = 5000;
const MIN_SIDE = 0.5;
const MAX_SIDE = 50;
const MIN_HEIGHT = 1.8;
const MAX_HEIGHT = 10;

const ROOM_WORDS: [RegExp, RoomType, string][] = [
  [/\b(sala da pranzo|dining room|dining)\b/, 'dining', 'Dining room'],
  [/\b(camera da letto|camera|stanza da letto|bedroom)\b/, 'bedroom', 'Bedroom'],
  [/\b(soggiorno|salotto|salone|living room|living|lounge)\b/, 'living', 'Living room'],
  [/\b(cucina|cucinotto|kitchen)\b/, 'kitchen', 'Kitchen'],
  [/\b(bagno|servizi|bathroom|toilet|wc)\b/, 'bathroom', 'Bathroom'],
  [/\b(studio|ufficio|office|study)\b/, 'office', 'Office'],
  [/\b(corridoio|disimpegno|ingresso|hallway|hall|corridor|entrance)\b/, 'hallway', 'Hallway'],
  [/\b(ripostiglio|cantina|sgabuzzino|storage|closet)\b/, 'storage', 'Storage'],
  [/\b(lavanderia|laundry)\b/, 'laundry', 'Laundry'],
  [/\b(balcone|terrazzo|terrazza|balcony|terrace)\b/, 'balcony', 'Balcony'],
];

const SIDES: [RegExp, Side][] = [
  [/\b(nord|north|n)\b/, 'north'],
  [/\b(sud|south|s)\b/, 'south'],
  [/\b(est|east|e)\b/, 'east'],
  [/\b(ovest|west|o|w)\b/, 'west'],
];

const COUNT_WORDS: Record<string, number> = {
  una: 1,
  un: 1,
  uno: 1,
  one: 1,
  a: 1,
  an: 1,
  due: 2,
  two: 2,
  tre: 3,
  three: 3,
  quattro: 4,
  four: 4,
};

const NUM = String.raw`(\d+(?:[.,]\d+)?)`;
const UNIT = String.raw`\s*(mm|cm|m|metri|meters?)?`;

function toMetres(raw: string, unit: string | undefined, fallback: 'm' | 'cm' = 'm'): number {
  const n = Number(raw.replace(',', '.'));
  const u = unit ?? fallback;
  if (u === 'cm') return n / 100;
  if (u === 'mm') return n / 1000;
  return n;
}

const inRange = (v: number, lo: number, hi: number): boolean =>
  Number.isFinite(v) && v >= lo && v <= hi;
const round = (v: number): number => Math.round(v * 1000) / 1000;

function findSide(text: string): Side | undefined {
  return SIDES.find(([re]) => re.test(text))?.[1];
}

function parseOpenings(part: string, warnings: string[]): ParsedOpening[] {
  const kindMatch =
    /\b(finestr[ae]|portafinestr[ae]|porta-finestra|port[ae]|windows?|doors?)\b/.exec(part);
  if (!kindMatch?.[1]) return [];
  const word = kindMatch[1];
  const kind: ParsedOpening['kind'] = /^(finestr|portafinestr|porta-finestra|window)/.test(word)
    ? 'window'
    : 'door';
  const countMatch = new RegExp(
    String.raw`\b(\d+|${Object.keys(COUNT_WORDS).join('|')})\s+${word}\b`,
  ).exec(part);
  const count = countMatch?.[1] ? (COUNT_WORDS[countMatch[1]] ?? Number(countMatch[1])) : 1;
  const afterKind = part.slice(kindMatch.index + word.length);
  const side =
    findSide(afterKind.replace(/\b(larg[ao]|alt[ao]|wide|high|tall|width|height)\b.*$/, ' ')) ??
    findSide(afterKind);
  if (!side) {
    warnings.push(
      `"${part.trim()}": wall side not recognised (use north/south/east/west or nord/sud/est/ovest)`,
    );
    return [];
  }
  const widthMatch =
    new RegExp(String.raw`\b(?:larg[ao]|width|wide|da)\s*(?:di\s*)?${NUM}${UNIT}`).exec(part) ??
    new RegExp(String.raw`${NUM}${UNIT}\s*(?:wide|di larghezza)`).exec(part);
  const heightMatch = new RegExp(
    String.raw`\b(?:alt[ao]|high|tall|height)\s*(?:di\s*)?${NUM}${UNIT}`,
  ).exec(part);
  const opening: ParsedOpening = { kind, side };
  if (widthMatch?.[1]) {
    const w = toMetres(
      widthMatch[1],
      widthMatch[2] === 'metri' || widthMatch[2]?.startsWith('meter') ? 'm' : widthMatch[2],
    );
    if (inRange(w, 0.3, 6)) opening.width = round(w);
    else warnings.push(`"${part.trim()}": opening width ${w} m out of range, default used`);
  }
  if (heightMatch?.[1]) {
    const h = toMetres(heightMatch[1], heightMatch[2] === 'metri' ? 'm' : heightMatch[2]);
    if (inRange(h, 0.3, 4)) opening.height = round(h);
  }
  if (!inRange(count, 1, 6)) return [opening];
  return Array.from({ length: count }, () => ({ ...opening }));
}

function parseClause(clause: string, warnings: string[]): ParsedRoom | undefined {
  const text = clause.toLowerCase();
  const room = ROOM_WORDS.find(([re]) => re.test(text));
  const dims = new RegExp(String.raw`${NUM}${UNIT}\s*[x×*]\s*${NUM}${UNIT}`).exec(text);
  if (!room && !dims) return undefined;
  if (!dims?.[1] || !dims[3]) {
    warnings.push(`"${clause.trim()}": dimensions missing (write e.g. "4x3 m")`);
    return undefined;
  }
  const unit = dims[2] ?? dims[4];
  const normUnit = (u: string | undefined) => (u === 'metri' || u?.startsWith('meter') ? 'm' : u);
  const width = toMetres(dims[1], normUnit(dims[2] ?? unit));
  const depth = toMetres(dims[3], normUnit(dims[4] ?? unit));
  if (!inRange(width, MIN_SIDE, MAX_SIDE) || !inRange(depth, MIN_SIDE, MAX_SIDE)) {
    warnings.push(`"${clause.trim()}": room sides must be between ${MIN_SIDE} and ${MAX_SIDE} m`);
    return undefined;
  }
  const result: ParsedRoom = {
    name: room ? capitalise(room[0].exec(text)?.[1] ?? room[2]) : 'Room',
    type: room?.[1] ?? 'other',
    width: round(width),
    depth: round(depth),
    openings: [],
    source: clause.trim(),
  };
  // Split on commas that are not decimal separators ("2,70").
  const parts = text.split(
    /,(?!\d)|\be\b(?=\s+(?:una|un|due|tre|\d+)?\s*(?:finestr|port))|\band\b/,
  );
  for (const part of parts) {
    if (/\b(finestr|portafinestr|porta|porte|window|door)/.test(part)) {
      result.openings.push(...parseOpenings(part, warnings));
      continue;
    }
    const h = new RegExp(
      String.raw`\b(?:altezza|alto|alta|h|height|ceiling|soffitto)\s*(?:di\s*|:\s*)?${NUM}${UNIT}`,
    ).exec(part);
    if (h?.[1]) {
      const height = toMetres(h[1], normUnit(h[2]));
      if (inRange(height, MIN_HEIGHT, MAX_HEIGHT)) result.height = round(height);
      else warnings.push(`"${clause.trim()}": height ${height} m out of range, default used`);
    }
  }
  return result;
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function parseRoomsText(input: string): ParseResult {
  const warnings: string[] = [];
  if (input.length > MAX_TEXT_LENGTH) {
    return { rooms: [], warnings: [`Text too long (max ${MAX_TEXT_LENGTH} characters)`] };
  }
  const rooms = input
    .split(/[\n;]+/)
    .map((c) => c.trim())
    .filter(Boolean)
    .map((c) => parseClause(c, warnings))
    .filter((r): r is ParsedRoom => r !== undefined);
  if (rooms.length === 0 && warnings.length === 0) {
    warnings.push(
      'No room recognised. Example: "soggiorno 5x4 m, altezza 2,70, finestra a nord larga 1,2 m"',
    );
  }
  return { rooms, warnings };
}

/** Partial room description for photo reconstruction: every measurement is optional. */
export interface RoomHint {
  name: string;
  type: RoomType;
  width?: number;
  depth?: number;
  height?: number;
}

/**
 * Reads a room name and whatever measurements are given ("soggiorno, altezza 2,70",
 * "camera larghezza 3,2"). Out-of-range numbers are dropped, never clamped.
 */
export function parseRoomHint(input: string): RoomHint {
  const text = input.slice(0, 300).toLowerCase();
  const room = ROOM_WORDS.find(([re]) => re.test(text));
  const hint: RoomHint = {
    name: room ? capitalise(room[0].exec(text)?.[1] ?? room[2]) : 'Room',
    type: room?.[1] ?? 'other',
  };
  const read = (re: RegExp, lo: number, hi: number): number | undefined => {
    const m = re.exec(text);
    if (!m?.[1]) return undefined;
    const v = toMetres(m[1], m[2] === 'metri' || m[2]?.startsWith('meter') ? 'm' : m[2]);
    return inRange(v, lo, hi) ? round(v) : undefined;
  };
  const dims = new RegExp(String.raw`${NUM}${UNIT}\s*[x×*]\s*${NUM}${UNIT}`).exec(text);
  const width = dims?.[1]
    ? read(new RegExp(String.raw`${NUM}${UNIT}`), MIN_SIDE, MAX_SIDE)
    : read(
        new RegExp(
          String.raw`\b(?:larghezza|largo|larga|width|wide)\s*(?:di\s*|:\s*)?${NUM}${UNIT}`,
        ),
        MIN_SIDE,
        MAX_SIDE,
      );
  const depth = dims?.[3]
    ? read(new RegExp(String.raw`[x×*]\s*${NUM}${UNIT}`), MIN_SIDE, MAX_SIDE)
    : read(
        new RegExp(
          String.raw`\b(?:profondit[aà]|profondo|profonda|lunghezza|lungo|lunga|depth|deep|length|long)\s*(?:di\s*|:\s*)?${NUM}${UNIT}`,
        ),
        MIN_SIDE,
        MAX_SIDE,
      );
  const height = read(
    new RegExp(
      String.raw`\b(?:altezza|alto|alta|h|height|ceiling|soffitto)\s*(?:di\s*|:\s*)?${NUM}${UNIT}`,
    ),
    MIN_HEIGHT,
    MAX_HEIGHT,
  );
  if (width !== undefined) hint.width = width;
  if (depth !== undefined) hint.depth = depth;
  if (height !== undefined) hint.height = height;
  return hint;
}
