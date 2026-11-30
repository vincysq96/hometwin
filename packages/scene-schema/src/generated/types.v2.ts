/* eslint-disable */
// AUTO-GENERATED from schema/scene.v2.schema.json by scripts/codegen.mjs. Do not edit.

/**
 * Stable client- or server-generated identifier (UUID recommended).
 *
 * This interface was referenced by `HomeScene`'s JSON-Schema
 * via the `definition` "Id".
 */
export type Id = string;
/**
 * A coordinate in metres.
 *
 * This interface was referenced by `HomeScene`'s JSON-Schema
 * via the `definition` "Coordinate".
 */
export type Coordinate = number;
/**
 * This interface was referenced by `HomeScene`'s JSON-Schema
 * via the `definition` "RoomType".
 */
export type RoomType =
  | 'living'
  | 'kitchen'
  | 'dining'
  | 'bedroom'
  | 'bathroom'
  | 'office'
  | 'hallway'
  | 'storage'
  | 'laundry'
  | 'balcony'
  | 'other';
/**
 * How the planes were made in the editor (for re-editing). The planes are the truth.
 *
 * This interface was referenced by `HomeScene`'s JSON-Schema
 * via the `definition` "CeilingPreset".
 */
export type CeilingPreset =
  | {
      kind: 'flat';
      height: Length;
    }
  | {
      kind: 'shed';
      lowHeight: Length;
      highHeight: Length;
      /**
       * Direction in which the ceiling rises (radians, 0 = +X).
       */
      riseAngle: number;
    }
  | {
      kind: 'gable';
      eaveHeight: Length;
      ridgeHeight: Length;
      /**
       * Direction of the ridge line (radians, 0 = along +X).
       */
      ridgeAngle: number;
      /**
       * Ridge position across the room as a fraction of its width (0 = centred).
       */
      ridgeOffset: number;
    }
  | {
      kind: 'custom';
    };
/**
 * A positive length in metres, bounded to keep documents sane (max 1 km).
 *
 * This interface was referenced by `HomeScene`'s JSON-Schema
 * via the `definition` "Length".
 */
export type Length = number;
/**
 * A positive length in metres, bounded to keep documents sane (max 1 km).
 */
export type Length1 = number;
/**
 * A positive length in metres, bounded to keep documents sane (max 1 km).
 */
export type Length2 = number;
/**
 * A positive length in metres, bounded to keep documents sane (max 1 km).
 */
export type Length3 = number;
/**
 * A positive length in metres, bounded to keep documents sane (max 1 km).
 */
export type Length4 = number;
/**
 * A positive length in metres, bounded to keep documents sane (max 1 km).
 */
export type Length5 = number;
/**
 * A positive length in metres, bounded to keep documents sane (max 1 km).
 */
export type Length6 = number;

/**
 * HomeTwin scene document, schema version 2. Units: metres. Coordinate system: right-handed, Y-up, floor plane XZ (see docs/adr/0003-units-and-coordinate-system.md). A scene is split into the home geometry (shared by all variants) and one variant layout (furniture + materials).
 */
export interface HomeScene {
  schemaVersion: 2;
  geometry: HomeGeometry;
  variant: VariantLayout;
}
/**
 * Geometry of the home, shared by all variants. The user-edited 2D plan is the source of truth.
 *
 * This interface was referenced by `HomeScene`'s JSON-Schema
 * via the `definition` "HomeGeometry".
 */
export interface HomeGeometry {
  schemaVersion: 2;
  /**
   * @minItems 1
   * @maxItems 50
   */
  floors: [Floor, ...Floor[]];
  layers?: {
    [k: string]: LayerData;
  };
}
/**
 * This interface was referenced by `HomeScene`'s JSON-Schema
 * via the `definition` "Floor".
 */
export interface Floor {
  id: Id;
  name: string;
  level: number;
  elevation: Coordinate;
  /**
   * @maxItems 500
   */
  rooms: Room[];
  /**
   * @maxItems 5000
   */
  walls: Wall[];
  /**
   * @maxItems 5000
   */
  openings: Opening[];
  /**
   * @maxItems 50
   */
  stairs?: Stair[];
  /**
   * @maxItems 50
   */
  voids?: FloorVoid[];
}
/**
 * A room is a simple (non self-intersecting) polygon on the floor plane. Winding order is not significant; consumers normalise it.
 *
 * This interface was referenced by `HomeScene`'s JSON-Schema
 * via the `definition` "Room".
 */
export interface Room {
  id: Id;
  name: string;
  type: RoomType;
  /**
   * @minItems 3
   * @maxItems 256
   */
  outline: [Vec2, Vec2, Vec2, ...Vec2[]];
  provenance?: Provenance;
  ceiling: Ceiling;
  /**
   * @maxItems 200
   */
  beams?: Beam[];
  /**
   * @maxItems 50
   */
  skylights?: Skylight[];
}
/**
 * A point on the floor plane (X, Z) in metres.
 *
 * This interface was referenced by `HomeScene`'s JSON-Schema
 * via the `definition` "Vec2".
 */
export interface Vec2 {
  x: Coordinate;
  z: Coordinate;
}
/**
 * Who produced an element: the user or an AI pipeline stage (with confidence).
 *
 * This interface was referenced by `HomeScene`'s JSON-Schema
 * via the `definition` "Provenance".
 */
export interface Provenance {
  source: 'manual' | 'text' | 'ai';
  confidence?: number;
  /**
   * True once the user accepted or edited an AI proposal.
   */
  reviewed?: boolean;
}
/**
 * The ceiling height at a point is the lowest of the planes there (sloped attics, gables, knee walls).
 *
 * This interface was referenced by `HomeScene`'s JSON-Schema
 * via the `definition` "Ceiling".
 */
export interface Ceiling {
  /**
   * @minItems 1
   * @maxItems 16
   */
  planes:
    | [Plane]
    | [Plane, Plane]
    | [Plane, Plane, Plane]
    | [Plane, Plane, Plane, Plane]
    | [Plane, Plane, Plane, Plane, Plane]
    | [Plane, Plane, Plane, Plane, Plane, Plane]
    | [Plane, Plane, Plane, Plane, Plane, Plane, Plane]
    | [Plane, Plane, Plane, Plane, Plane, Plane, Plane, Plane]
    | [Plane, Plane, Plane, Plane, Plane, Plane, Plane, Plane, Plane]
    | [Plane, Plane, Plane, Plane, Plane, Plane, Plane, Plane, Plane, Plane]
    | [Plane, Plane, Plane, Plane, Plane, Plane, Plane, Plane, Plane, Plane, Plane]
    | [Plane, Plane, Plane, Plane, Plane, Plane, Plane, Plane, Plane, Plane, Plane, Plane]
    | [Plane, Plane, Plane, Plane, Plane, Plane, Plane, Plane, Plane, Plane, Plane, Plane, Plane]
    | [
        Plane,
        Plane,
        Plane,
        Plane,
        Plane,
        Plane,
        Plane,
        Plane,
        Plane,
        Plane,
        Plane,
        Plane,
        Plane,
        Plane
      ]
    | [
        Plane,
        Plane,
        Plane,
        Plane,
        Plane,
        Plane,
        Plane,
        Plane,
        Plane,
        Plane,
        Plane,
        Plane,
        Plane,
        Plane,
        Plane
      ]
    | [
        Plane,
        Plane,
        Plane,
        Plane,
        Plane,
        Plane,
        Plane,
        Plane,
        Plane,
        Plane,
        Plane,
        Plane,
        Plane,
        Plane,
        Plane,
        Plane
      ];
  preset: CeilingPreset;
}
/**
 * Ceiling plane: height above the floor at (x, z) is a·x + b·z + c (metres, world X/Z).
 *
 * This interface was referenced by `HomeScene`'s JSON-Schema
 * via the `definition` "Plane".
 */
export interface Plane {
  a: number;
  b: number;
  c: Coordinate;
}
/**
 * Exposed beam: a straight member with a rectangular section, from start to end (world metres, Y = height above the floor).
 *
 * This interface was referenced by `HomeScene`'s JSON-Schema
 * via the `definition` "Beam".
 */
export interface Beam {
  id: Id;
  start: Vec3;
  end: Vec3;
  width: Length1;
  height: Length2;
  materialId?: Id;
}
/**
 * A 3D vector in metres (Y-up).
 *
 * This interface was referenced by `HomeScene`'s JSON-Schema
 * via the `definition` "Vec3".
 */
export interface Vec3 {
  x: Coordinate;
  y: Coordinate;
  z: Coordinate;
}
/**
 * Roof window lying on the ceiling at its centre (size measured along the ceiling).
 *
 * This interface was referenced by `HomeScene`'s JSON-Schema
 * via the `definition` "Skylight".
 */
export interface Skylight {
  id: Id;
  center: Vec2;
  width: Length3;
  length: Length4;
  /**
   * Radians around +Y.
   */
  rotation: number;
}
/**
 * This interface was referenced by `HomeScene`'s JSON-Schema
 * via the `definition` "Wall".
 */
export interface Wall {
  id: Id;
  start: Vec2;
  end: Vec2;
  thickness: Length;
  height: Length;
  provenance?: Provenance;
}
/**
 * A door or window cut into a wall. offset = distance in metres from the wall start to the near edge of the opening, measured along the wall.
 *
 * This interface was referenced by `HomeScene`'s JSON-Schema
 * via the `definition` "Opening".
 */
export interface Opening {
  id: Id;
  wallId: Id;
  kind: 'door' | 'window' | 'passage';
  offset: number;
  width: Length;
  height: Length;
  sillHeight: number;
  provenance?: Provenance;
}
/**
 * A stair on this floor rising to another floor. Steps are generated from these parameters.
 *
 * This interface was referenced by `HomeScene`'s JSON-Schema
 * via the `definition` "Stair".
 */
export interface Stair {
  id: Id;
  kind: 'straight' | 'l' | 'u' | 'spiral';
  toFloorId: Id;
  origin: Vec21;
  /**
   * Radians around +Y.
   */
  rotation: number;
  width: Length5;
  run: Length6;
  steps: number;
  turn: 'left' | 'right';
}
/**
 * A point on the floor plane (X, Z) in metres.
 */
export interface Vec21 {
  x: Coordinate;
  z: Coordinate;
}
/**
 * Hole in this floor's slab (e.g. the stairwell of a stair coming from the floor below).
 *
 * This interface was referenced by `HomeScene`'s JSON-Schema
 * via the `definition` "FloorVoid".
 */
export interface FloorVoid {
  id: Id;
  /**
   * @minItems 3
   * @maxItems 64
   */
  outline: [Vec2, Vec2, Vec2, ...Vec2[]];
}
/**
 * Extension point for future layers (e.g. smart devices). Each layer is owned by a plugin namespace and carries its own versioned payload; the core never interprets it.
 *
 * This interface was referenced by `HomeScene`'s JSON-Schema
 * via the `definition` "LayerData".
 */
export interface LayerData {
  layerVersion: number;
  data: {};
}
/**
 * What differs between variants of the same home: furniture, materials and the applied style.
 *
 * This interface was referenced by `HomeScene`'s JSON-Schema
 * via the `definition` "VariantLayout".
 */
export interface VariantLayout {
  schemaVersion: 2;
  styleId?: Id;
  /**
   * @maxItems 5000
   */
  furniture: FurnitureItem[];
  /**
   * @maxItems 10000
   */
  materials: MaterialAssignment[];
}
/**
 * A piece of furniture placed in the home. position is the centre of the bottom face of the bounding box: x and z in world coordinates, y above the level of the item's floor; rotationY is the yaw in radians around +Y.
 *
 * This interface was referenced by `HomeScene`'s JSON-Schema
 * via the `definition` "FurnitureItem".
 */
export interface FurnitureItem {
  id: Id;
  assetId: Id;
  floorId: Id;
  roomId?: Id;
  label?: string;
  position: Vec3;
  rotationY: number;
  scale: Scale3;
  dimensions: Size3;
  locked?: boolean;
  provenance?: Provenance;
}
/**
 * Non-uniform scale factors relative to the catalog asset's real size.
 *
 * This interface was referenced by `HomeScene`'s JSON-Schema
 * via the `definition` "Scale3".
 */
export interface Scale3 {
  x: number;
  y: number;
  z: number;
}
/**
 * Real-world bounding box size in metres: x = width, y = height, z = depth.
 *
 * This interface was referenced by `HomeScene`'s JSON-Schema
 * via the `definition` "Size3".
 */
export interface Size3 {
  x: Length;
  y: Length;
  z: Length;
}
/**
 * This interface was referenced by `HomeScene`'s JSON-Schema
 * via the `definition` "MaterialAssignment".
 */
export interface MaterialAssignment {
  targetKind: 'roomFloor' | 'roomCeiling' | 'wall';
  targetId: Id;
  materialId: Id;
}
