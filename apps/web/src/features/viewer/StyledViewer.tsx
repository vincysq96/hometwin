import type { CatalogAsset } from '@hometwin/catalog';
import type { HomeGeometry, HomeScene } from '@hometwin/scene-schema';
import { OrbitControls } from '@react-three/drei';
import { Canvas, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { Shape, Vector2, type Group, type Vector3 } from 'three';
import { wallBoxes } from '../editor/scene3d-math';
import type { CameraLink } from './camera-link';
import { canvasPng, exportGlb, type ExportMetadata } from './export';
import { FurnitureModel } from './FurnitureModel';
import { FloorMesh, StyleLights, WallMesh } from './SurfaceMeshes';
import { resolveSurfaces, type SurfaceCatalog } from './surfaces';
import { floorBounds, roomShapePoints } from './walls';

export interface ViewerExports {
  png(): Promise<Blob>;
  glb(meta: ExportMetadata): Promise<Blob>;
}

/** The part of drei's OrbitControls the camera link needs. */
interface Orbit {
  target: Vector3;
  update(): void;
  addEventListener(type: 'change', fn: () => void): void;
  removeEventListener(type: 'change', fn: () => void): void;
}

function CameraSync({ id, link }: { id: string; link: CameraLink }) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as Orbit | null;
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    if (!controls) return;
    const onChange = () => {
      link.publish(id, {
        position: camera.position.toArray(),
        target: controls.target.toArray(),
      });
    };
    controls.addEventListener('change', onChange);
    const unsubscribe = link.subscribe(id, (pose) => {
      camera.position.set(...pose.position);
      controls.target.set(...pose.target);
      controls.update();
      invalidate();
    });
    return () => {
      controls.removeEventListener('change', onChange);
      unsubscribe();
    };
  }, [camera, controls, id, link, invalidate]);
  return null;
}

function ExportBridge({
  root,
  onReady,
}: {
  root: React.RefObject<Group | null>;
  onReady: (api: ViewerExports) => void;
}) {
  const { gl, scene, camera } = useThree();
  useEffect(() => {
    onReady({
      png: () => {
        gl.render(scene, camera); // fresh frame (the buffer is preserved for toBlob)
        return canvasPng(gl.domElement);
      },
      glb: (meta) => {
        if (!root.current) return Promise.reject(new Error('Nothing to export'));
        return exportGlb(root.current, meta);
      },
    });
  }, [gl, scene, camera, root, onReady]);
  return null;
}

/**
 * Read-only 3D view of one variant with its style: finishes, lighting and furniture (full-detail
 * models, so screenshots and exports match). Lazy-loaded with the rest of three.js.
 */
export default function StyledViewer({
  id,
  geometry,
  layout,
  assets,
  surfaces,
  label,
  link,
  onReady,
}: {
  id: string;
  geometry: HomeGeometry;
  layout: HomeScene['variant'];
  assets: ReadonlyMap<string, CatalogAsset>;
  surfaces: SurfaceCatalog;
  label: string;
  link?: CameraLink;
  onReady?: (api: ViewerExports) => void;
}) {
  const root = useRef<Group>(null);
  const resolved = useMemo(() => resolveSurfaces(layout, surfaces), [layout, surfaces]);
  const { center, radius } = useMemo(() => floorBounds(geometry), [geometry]);
  const floors = useMemo(
    () =>
      geometry.floors.map((f) => ({
        floor: f,
        rooms: f.rooms.map((r) => ({
          id: r.id,
          shape: new Shape(roomShapePoints(r.outline).map(([x, y]) => new Vector2(x, y))),
        })),
      })),
    [geometry],
  );

  return (
    <div className="viewer" role="img" aria-label={label}>
      <Canvas
        camera={{
          // Steep three-quarter view: floors and furniture stay visible over the walls.
          position: [center[0] + radius * 0.5, radius * 2.4, center[2] + radius * 1.3],
          fov: 45,
          near: 0.05,
          far: 500,
        }}
        dpr={[1, 2]}
        frameloop="demand"
        gl={{ preserveDrawingBuffer: true }}
      >
        <StyleLights lighting={resolved.lighting} />
        <group ref={root} name="home">
          {floors.map(({ floor, rooms }) => (
            <group key={floor.id} name={`floor-${floor.id}`}>
              {rooms.map((r) => (
                <FloorMesh
                  key={r.id}
                  shape={r.shape}
                  elevation={floor.elevation}
                  material={resolved.floor(r.id)}
                />
              ))}
              {floor.walls.flatMap((w) =>
                wallBoxes(w, floor.openings, floor.elevation).map((b) => (
                  <WallMesh
                    key={b.key}
                    position={b.position}
                    rotationY={b.rotationY}
                    size={b.size}
                    material={resolved.wall(w.id)}
                  />
                )),
              )}
            </group>
          ))}
          {layout.furniture.map((item) => (
            <group
              key={item.id}
              name={item.label ?? item.assetId}
              position={[item.position.x, item.position.y, item.position.z]}
              rotation-y={item.rotationY}
            >
              <FurnitureModel item={item} asset={assets.get(item.assetId)} lod={false} />
            </group>
          ))}
        </group>
        <OrbitControls
          makeDefault
          target={[center[0], 0, center[2]]}
          maxPolarAngle={Math.PI / 2 - 0.05}
        />
        {link && <CameraSync id={id} link={link} />}
        {onReady && <ExportBridge root={root} onReady={onReady} />}
      </Canvas>
    </div>
  );
}
