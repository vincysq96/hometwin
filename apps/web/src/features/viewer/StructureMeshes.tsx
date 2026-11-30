import type { CatalogMaterial } from '@hometwin/catalog';
import type { Floor, HomeGeometry } from '@hometwin/scene-schema';
import type { ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import {
  BufferGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Float32BufferAttribute,
  MeshStandardMaterial,
  Shape,
  Vector2,
} from 'three';
import {
  beamBox,
  ceilingSurfaces,
  floorHoles,
  skylightGlass,
  skylightOutline,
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
}: {
  geometry: HomeGeometry;
  floor: Floor;
  finishes: FloorFinishes;
  wallHighlight?: (wallId: string) => string | undefined;
  onWallClick?: (wallId: string, e: ThreeEvent<MouseEvent>) => void;
}) {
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
        prisms: wallPrisms(w, floor.openings, floor.rooms),
      })),
    [floor],
  );
  const stairs = useMemo(
    () => (floor.stairs ?? []).flatMap((st) => stairBoxes(geometry, floor, st)),
    [geometry, floor],
  );
  const beamFinish = useFinish(undefined, BEAM_COLOR);
  const stairFinish = useFinish(undefined, STAIR_COLOR);

  return (
    <group name={`floor-${floor.id}`}>
      {rooms.map((r) => (
        <group key={r.id} name={`room-${r.id}`}>
          <FloorMesh shape={r.shape} elevation={floor.elevation} material={finishes.floor(r.id)} />
          {r.ceilings.map((s) => (
            <CeilingMesh key={s.key} surface={s} />
          ))}
          {r.glass.map((s) => (
            <GlassMesh key={s.key} surface={s} />
          ))}
          {r.beams.map((b) => (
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
      {walls.map(({ wall, frame, prisms }) => (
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
        </group>
      ))}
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
