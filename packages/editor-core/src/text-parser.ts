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
  /** "portafinestra": a window down to the floor (M9). */
  french?: true;
  side: Side;
  width?: number;
  height?: number;
}

export type Corner = 'north-east' | 'north-west' | 'south-east' | 'south-west';

/** Non-rectangular rooms from text (M6): the bounding rectangle minus a rectangular cut-out. */
export type ParsedShape =
  | { kind: 'L'; notchWidth: number; notchDepth: number; corner: Corner }
  | { kind: 'U'; notchWidth: number; notchDepth: number; side: Side };

export interface ParsedRoom {
  name: string;
  type: RoomType;
  width: number;
  depth: number;
  height?: number;
  shape?: ParsedShape;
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

/** Room type and English default name for a free label ("Cucina", "camera 2", "WC"). */
export function roomTypeFromName(label: string): { type: RoomType; name: string } | undefined {
  const text = label.toLowerCase();
  const hit = ROOM_WORDS.find(([re]) => re.test(text));
  return hit ? { type: hit[1], name: hit[2] } : undefined;
}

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
  const opening: ParsedOpening = {
    kind,
    ...(/^(portafinestr|porta-finestra)/.test(word) ? { french: true as const } : {}),
    side,
  };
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
  const shape = parseShape(text, result.width, result.depth, clause, warnings);
  if (shape) result.shape = shape;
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

const CORNERS: [RegExp, Corner][] = [
  [/\b(nord|north)[\s-]*(est|east)\b/, 'north-east'],
  [/\b(nord|north)[\s-]*(ovest|west)\b/, 'north-west'],
  [/\b(sud|south)[\s-]*(est|east)\b/, 'south-east'],
  [/\b(sud|south)[\s-]*(ovest|west)\b/, 'south-west'],
];

/**
 * "a L" / "L-shaped" / "a U" / "U-shaped", with an optional cut-out "rientro 2x2 a nord-est"
 * ("notch 2x2 north-east"). L cut-outs sit in a corner, U cut-outs in the middle of a side.
 */
function parseShape(
  text: string,
  width: number,
  depth: number,
  clause: string,
  warnings: string[],
): ParsedShape | undefined {
  const kindMatch = /\b(?:a|forma di|shaped like an?)\s+(l|u)\b|\b(l|u)-shaped\b/.exec(text);
  const letter = (kindMatch?.[1] ?? kindMatch?.[2])?.toUpperCase();
  if (letter !== 'L' && letter !== 'U') return undefined;
  const notch = new RegExp(
    String.raw`\b(?:rientro|incavo|notch|cut[- ]?out)\s*(?:di\s*)?${NUM}${UNIT}\s*[x×*]\s*${NUM}${UNIT}`,
  ).exec(text);
  const unit = (u: string | undefined) => (u === 'metri' || u?.startsWith('meter') ? 'm' : u);
  let nw = width / 2;
  let nd = depth / 2;
  if (notch?.[1] && notch[3]) {
    nw = toMetres(notch[1], unit(notch[2] ?? notch[4]));
    nd = toMetres(notch[3], unit(notch[4] ?? notch[2]));
  } else {
    warnings.push(
      `"${clause.trim()}": cut-out size not given, half the room used (write e.g. "rientro 2x2 a nord-est")`,
    );
  }
  const after = notch ? text.slice(notch.index + notch[0].length) : text;
  if (letter === 'L') {
    if (!(nw < width - 0.3 && nd < depth - 0.3 && nw >= 0.3 && nd >= 0.3)) {
      warnings.push(`"${clause.trim()}": the cut-out must be smaller than the room`);
      return undefined;
    }
    const corner = CORNERS.find(([re]) => re.test(after))?.[1] ?? 'north-east';
    return { kind: 'L', notchWidth: round(nw), notchDepth: round(nd), corner };
  }
  const side = findSide(after) ?? 'north';
  const along = side === 'north' || side === 'south' ? width : depth;
  const across = side === 'north' || side === 'south' ? depth : width;
  if (!(nw < along - 0.6 && nd < across - 0.3 && nw >= 0.3 && nd >= 0.3)) {
    warnings.push(`"${clause.trim()}": the cut-out must leave both arms of the U`);
    return undefined;
  }
  return { kind: 'U', notchWidth: round(nw), notchDepth: round(nd), side };
}

/** Outline (origin at the north-west corner, x east, z south) of a parsed room. */
export function parsedOutline(
  room: Pick<ParsedRoom, 'width' | 'depth' | 'shape'>,
): { x: number; z: number }[] {
  const { width: w, depth: d, shape } = room;
  if (!shape) {
    return [
      { x: 0, z: 0 },
      { x: w, z: 0 },
      { x: w, z: d },
      { x: 0, z: d },
    ];
  }
  const { notchWidth: a, notchDepth: b } = shape;
  if (shape.kind === 'L') {
    const L: Record<Corner, [number, number][]> = {
      'north-east': [
        [0, 0],
        [w - a, 0],
        [w - a, b],
        [w, b],
        [w, d],
        [0, d],
      ],
      'north-west': [
        [a, 0],
        [w, 0],
        [w, d],
        [0, d],
        [0, b],
        [a, b],
      ],
      'south-east': [
        [0, 0],
        [w, 0],
        [w, d - b],
        [w - a, d - b],
        [w - a, d],
        [0, d],
      ],
      'south-west': [
        [0, 0],
        [w, 0],
        [w, d],
        [a, d],
        [a, d - b],
        [0, d - b],
      ],
    };
    return L[shape.corner].map(([x, z]) => ({ x, z }));
  }
  const c = (w - a) / 2; // centred cut-out (north/south) …
  const e = (d - a) / 2; // … or (east/west)
  const U: Record<Side, [number, number][]> = {
    north: [
      [0, 0],
      [c, 0],
      [c, b],
      [c + a, b],
      [c + a, 0],
      [w, 0],
      [w, d],
      [0, d],
    ],
    south: [
      [0, 0],
      [w, 0],
      [w, d],
      [c + a, d],
      [c + a, d - b],
      [c, d - b],
      [c, d],
      [0, d],
    ],
    east: [
      [0, 0],
      [w, 0],
      [w, e],
      [w - b, e],
      [w - b, e + a],
      [w, e + a],
      [w, d],
      [0, d],
    ],
    west: [
      [0, 0],
      [w, 0],
      [w, d],
      [0, d],
      [0, e + a],
      [b, e + a],
      [b, e],
      [0, e],
    ],
  };
  return U[shape.side].map(([x, z]) => ({ x, z }));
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
