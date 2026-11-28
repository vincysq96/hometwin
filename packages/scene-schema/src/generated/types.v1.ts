/* eslint-disable */
// AUTO-GENERATED from schema/scene.v1.schema.json by scripts/codegen.mjs. Do not edit.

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
 * A positive length in metres, bounded to keep documents sane (max 1 km).
 *
 * This interface was referenced by `HomeScene`'s JSON-Schema
 * via the `definition` "Length".
 */
export type Length = number;

/**
 * HomeTwin scene document, schema version 1. Units: metres. Coordinate system: right-handed, Y-up, floor plane XZ (see docs/adr/0003-units-and-coordinate-system.md). A scene is split into the home geometry (shared by all variants) and one variant layout (furniture + materials).
 */
export interface HomeScene {
  schemaVersion: 1;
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
  schemaVersion: 1;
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
  ceilingHeight: Length;
  provenance?: Provenance;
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
  schemaVersion: 1;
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
 * A piece of furniture placed in the home. position is the centre of the bottom face of the bounding box, in world coordinates; rotationY is the yaw in radians around +Y.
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
