import type { CatalogMaterial } from '@hometwin/catalog';
import type { Floor, HomeGeometry } from '@hometwin/scene-schema';
import type { ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import {
  BufferGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Mesh,
  MeshStandardMaterial,
  Shape,
  Vector2,
  type Group,
} from 'three';
import {
  CAP_THICKNESS,
  cutPrisms,
  openingParts,
  wallCaps,
  wallFootings,
  type Box,
} from './modern3d';
import {
  beamBox,
  ceilingSurfaces,
  floorHoles,
  skylightGlass,
  skylightOutline,
  roofSurfaces,
  stairBoxes,
  stairwellsAbove,
  wallFrame,
  wallPrisms,
  type Surface,
} from './structure3d';
import { FloorMesh, useFinish, scaleUv } from './SurfaceMeshes';
import { DEFAULT_WALL_COLOR, uvRepeat } from './surfaces';
import { roomShapePoints } from './walls';

const CEILING_COLOR = '#fbfaf7';
const BEAM_COLOR = '#8a6a45';
const STAIR_COLOR = '#c9b393';
// M7 dollhouse look (ADR 0018): charcoal caps and slab sides, warm white frames.
const CAP_COLOR = '#2f3133';
const SLAB_COLOR = '#3a3c3f';
const ROOF_COLOR = '#8c6a5d';
const FRAME_COLOR = '#f2efe9';
const LEAF_COLOR = '#e6dfd3';

/**
 * The M7 "dollhouse" look: walls cut at `cut` metres with a dark cap (ceilings, beams and
 * skylights hidden), a slab of `slab` metres under the floor, frames in the openings, and shadows.
 * Without it the structure renders as in M6.
 */
export interface StructureLook {
  cut?: number | undefined;
  slab?: number | undefined;
  frames?: boolean;
  shadows?: boolean;
  /** Roofs over the attic rooms (M10); drawn only when the walls are whole. */
  roof?: boolean;
}

function useDisposed(value: { dispose(): void }) {
  useEffect(
    () => () => {
      value.dispose();
    },
    [value],
  );
}

function useSurfaceGeometry(surface: Surface) {
  const geometry = useMemo(() => {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(surface.positions, 3));
    g.setIndex(surface.indices);
    g.computeVertexNormals();
    return g;
  }, [surface]);
  useDisposed(geometry);
  return geometry;
}

function CeilingMesh({ surface }: { surface: Surface }) {
  const geometry = useSurfaceGeometry(surface);
  const finish = useFinish(undefined, CEILING_COLOR);
  return <mesh geometry={geometry} material={finish} name="ceiling" />;
}

function RoofMesh({ surface }: { surface: Surface }) {
  const geometry = useSurfaceGeometry(surface);
  const finish = useMemo(
    () => new MeshStandardMaterial({ color: ROOF_COLOR, roughness: 0.85, side: DoubleSide }),
    [],
  );
  useDisposed(finish);
  return <mesh geometry={geometry} material={finish} name="roof" />;
}

function GlassMesh({ surface }: { surface: Surface }) {
  const geometry = useSurfaceGeometry(surface);
  const glass = useMemo(
    () =>
      new MeshStandardMaterial({
        color: '#bfe0f7',
        transparent: true,
        opacity: 0.45,
        side: DoubleSide,
        roughness: 0.1,
      }),
    [],
  );
  useDisposed(glass);
  return <mesh geometry={geometry} material={glass} name="skylight" />;
}

function useColor(color: string) {
  const m = useMemo(() => new MeshStandardMaterial({ color, roughness: 0.7 }), [color]);
  useDisposed(m);
  return m;
}

function Boxes({
  boxes,
  material,
  name,
}: {
  boxes: Box[];
  material: MeshStandardMaterial;
  name: string;
}) {
  return (
    <>
      {boxes.map((b) => (
        <mesh
          key={b.key}
          position={b.position}
          rotation-y={b.rotationY}
          material={material}
          name={name}
        >
          <boxGeometry args={b.size} />
        </mesh>
      ))}
    </>
  );
}

/** Slab under the rooms of a floor: the room outlines extruded down, plus the wall footings. */
function Slab({
  floor,
  thickness,
  material,
}: {
  floor: Floor;
  thickness: number;
  material: MeshStandardMaterial;
}) {
  const geometry = useMemo(() => {
    const shapes = floor.rooms.map(
      (r) => new Shape(roomShapePoints(r.outline).map(([x, y]) => new Vector2(x, y))),
    );
    const g = new ExtrudeGeometry(shapes, { depth: thickness, bevelEnabled: false });
    // Same plane as the room floors (shape rotated −90° about x), extruded downwards.
    g.rotateX(-Math.PI / 2);
    g.translate(0, floor.elevation - thickness - 0.002, 0);
    return g;
  }, [floor, thickness]);
  useDisposed(geometry);
  const footings = useMemo(() => wallFootings(floor, thickness), [floor, thickness]);
  return (
    <group name="slab">
      <mesh geometry={geometry} material={material} />
      <Boxes boxes={footings} material={material} name="slab" />
    </group>
  );
}

function WallPiece({
  outline,
  thickness,
  material,
  highlight,
}: {
  outline: [number, number][];
  thickness: number;
  material: CatalogMaterial | undefined;
  highlight: string | undefined;
}) {
  const geometry = useMemo(() => {
    const shape = new Shape(outline.map(([u, v]) => new Vector2(u, v)));
    const g = new ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
    g.translate(0, 0, -thickness / 2);
    // Extrude UVs are the shape coordinates in metres on the faces: divide by the tile size.
    const [su] = uvRepeat(material, 1, 1);
    return scaleUv(g, su, su);
  }, [outline, thickness, material]);
  useDisposed(geometry);
  const finish = useFinish(material, DEFAULT_WALL_COLOR, highlight);
  return <mesh geometry={geometry} material={finish} name="wall" />;
}

export interface FloorFinishes {
  floor: (roomId: string) => CatalogMaterial | undefined;
  wall: (wallId: string) => CatalogMaterial | undefined;
}

/**
 * Everything built on one floor: room floors (with stairwells cut out), walls following the
 * ceilings, ceilings (with skylights and the stairwells of the floor above), exposed beams,
 * skylight glass and stairs. Used by the editor's 3D view, the styled viewer and the GLB export.
 */
export function FloorStructure({
  geometry,
  floor,
  finishes,
  wallHighlight,
  onWallClick,
  look,
}: {
  geometry: HomeGeometry;
  floor: Floor;
  finishes: FloorFinishes;
  wallHighlight?: (wallId: string) => string | undefined;
  onWallClick?: (wallId: string, e: ThreeEvent<MouseEvent>) => void;
  look?: StructureLook | undefined;
}) {
  const cut = look?.cut;
  const frames = look?.frames ?? false;
  const ref = useRef<Group>(null);
  const rooms = useMemo(
    () =>
      floor.rooms.map((r) => {
        const shape = new Shape(roomShapePoints(r.outline).map(([x, y]) => new Vector2(x, y)));
        for (const hole of floorHoles(floor, r)) {
          shape.holes.push(new Shape(roomShapePoints(hole).map(([x, y]) => new Vector2(x, y))));
        }
        const cut = [
          ...stairwellsAbove(geometry, floor, r),
          ...(r.skylights ?? []).map(skylightOutline),
        ];
        return {
          id: r.id,
          shape,
          ceilings: ceilingSurfaces(r, floor.elevation, cut),
          glass: (r.skylights ?? []).flatMap((k) => skylightGlass(r, k, floor.elevation) ?? []),
          beams: (r.beams ?? []).map((b) => ({ id: b.id, ...beamBox(b, floor.elevation) })),
        };
      }),
    [geometry, floor],
  );
  const walls = useMemo(
    () =>
      floor.walls.map((w) => ({
        wall: w,
        frame: wallFrame(w, floor.elevation),
        prisms: cutPrisms(wallPrisms(w, floor.openings, floor.rooms), cut),
        openings: frames
          ? floor.openings.filter((o) => o.wallId === w.id).map((o) => openingParts(w, o, cut))
          : [],
      })),
    [floor, cut, frames],
  );
  const stairs = useMemo(
    () => (floor.stairs ?? []).flatMap((st) => stairBoxes(geometry, floor, st)),
    [geometry, floor],
  );
  const roofs = useMemo(() => roofSurfaces(geometry, floor), [geometry, floor]);
  const beamFinish = useFinish(undefined, BEAM_COLOR);
  const stairFinish = useFinish(undefined, STAIR_COLOR);
  const capFinish = useColor(CAP_COLOR);
  const slabFinish = useColor(SLAB_COLOR);
  const frameFinish = useColor(FRAME_COLOR);
  const leafFinish = useColor(LEAF_COLOR);
  const paneFinish = useMemo(
    () =>
      new MeshStandardMaterial({
        color: '#dcebf2',
        transparent: true,
        opacity: 0.25,
        roughness: 0.05,
        metalness: 0.1,
        depthWrite: false,
      }),
    [],
  );
  useDisposed(paneFinish);
  const shadows = look?.shadows ?? false;
  // Shadow flags on every mesh of the floor, re-applied after each render (meshes come and go).
  useEffect(() => {
    ref.current?.traverse((o) => {
      if (o instanceof Mesh) {
        const transparent = (o.material as MeshStandardMaterial).transparent;
        o.castShadow = shadows && !transparent;
        o.receiveShadow = shadows;
      }
    });
  });
  // Ceilings, beams and skylights only when the walls are whole.
  const inside = cut === undefined;

  return (
    <group name={`floor-${floor.id}`} ref={ref}>
      {look?.slab !== undefined && look.slab > 0 && (
        <Slab floor={floor} thickness={look.slab} material={slabFinish} />
      )}
      {rooms.map((r) => (
        <group key={r.id} name={`room-${r.id}`}>
          <FloorMesh shape={r.shape} elevation={floor.elevation} material={finishes.floor(r.id)} />
          {inside && r.ceilings.map((s) => <CeilingMesh key={s.key} surface={s} />)}
          {inside && r.glass.map((s) => <GlassMesh key={s.key} surface={s} />)}
          {(inside ? r.beams : []).map((b) => (
            <mesh
              key={b.id}
              position={b.position}
              quaternion={b.quaternion}
              material={beamFinish}
              name="beam"
            >
              <boxGeometry args={b.size} />
            </mesh>
          ))}
        </group>
      ))}
      {walls.map(({ wall, frame, prisms, openings }) => (
        <group
          key={wall.id}
          position={frame.position}
          rotation-y={frame.rotationY}
          onClick={
            onWallClick
              ? (e) => {
                  onWallClick(wall.id, e);
                }
              : undefined
          }
        >
          {prisms.map((p) => (
            <WallPiece
              key={p.key}
              outline={p.outline}
              thickness={wall.thickness}
              material={finishes.wall(wall.id)}
              highlight={wallHighlight?.(wall.id)}
            />
          ))}
          {cut !== undefined &&
            prisms.flatMap(wallCaps).map((c) => (
              <mesh
                key={c.key}
                position={[c.center[0], c.center[1], 0]}
                rotation-z={c.angle}
                material={capFinish}
                name="wall-cap"
              >
                <boxGeometry args={[c.length, CAP_THICKNESS, wall.thickness + 0.004]} />
              </mesh>
            ))}
          {openings.map((o, i) => (
            <group key={i} name="opening">
              <Boxes boxes={o.frame} material={frameFinish} name="frame" />
              <Boxes boxes={o.sill} material={frameFinish} name="sill" />
              <Boxes boxes={o.leaf} material={leafFinish} name="door-leaf" />
              <Boxes boxes={o.glass} material={paneFinish} name="glass" />
            </group>
          ))}
        </group>
      ))}
      {look?.roof && inside && roofs.map((s) => <RoofMesh key={s.key} surface={s} />)}
      {stairs.map((b) => (
        <mesh
          key={b.key}
          position={b.position}
          rotation-y={b.rotationY}
          material={stairFinish}
          name="stair"
        >
          <boxGeometry args={b.size} />
        </mesh>
      ))}
    </group>
  );
}
