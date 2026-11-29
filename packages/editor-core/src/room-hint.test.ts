import { describe, expect, it } from 'vitest';
import { parseRoomHint } from './text-parser';

describe('parseRoomHint', () => {
  it('reads a room with only the ceiling height', () => {
    expect(parseRoomHint('soggiorno, altezza 2,70')).toEqual({
      name: 'Soggiorno',
      type: 'living',
      height: 2.7,
    });
  });

  it('reads named sides, units and the WxD form', () => {
    expect(parseRoomHint('Camera larghezza 320 cm, profondità 4 m')).toMatchObject({
      type: 'bedroom',
      width: 3.2,
      depth: 4,
    });
    expect(parseRoomHint('kitchen 3.5x2,8 m height 2.6')).toMatchObject({
      type: 'kitchen',
      width: 3.5,
      depth: 2.8,
      height: 2.6,
    });
  });

  it('defaults the name and drops out-of-range values', () => {
    expect(parseRoomHint('altezza 25, largo 0,1')).toEqual({ name: 'Room', type: 'other' });
    expect(parseRoomHint('')).toEqual({ name: 'Room', type: 'other' });
  });
});
