import type { CatalogAsset } from '@hometwin/catalog';
import type { HomeGeometry, HomeScene } from '@hometwin/scene-schema';
import { OrbitControls } from '@react-three/drei';
import { Canvas, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { PerspectiveCamera, type Group, type Vector3 } from 'three';
import { useBackdrop } from '../design/theme';
import type { CameraLink } from './camera-link';
import { canvasPng, exportGlb, type ExportMetadata } from './export';
import { FurnitureModel } from './FurnitureModel';
import { qualitySettings } from './modern3d';
import { Studio } from './ModernStage';
import { cutHeight, useRenderPrefs } from './render-prefs';
import { FloorStructure } from './StructureMeshes';
import { presetPose, studioFrame, type CameraPreset, PLINTH, SLAB } from './studio-frame';
import { resolveSurfaces, type SurfaceCatalog } from './surfaces';

export type { CameraPreset } from './studio-frame';

export interface ViewerExports {
  png(): Promise<Blob>;
  glb(meta: ExportMetadata): Promise<Blob>;
}

/** The part of drei's OrbitControls the camera link and the rig need. */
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

/** Moves the camera when the preset, the focused room or the reset counter change. */
function CameraRig({
  preset,
  center,
  radius,
  focus,
  resetKey,
}: {
  preset: CameraPreset;
  center: [number, number, number];
  radius: number;
  focus: [number, number, number] | undefined;
  resetKey: number;
}) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as Orbit | null;
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    if (!(camera instanceof PerspectiveCamera)) return;
    const pose = focus
      ? presetPose(preset, focus, Math.max(2.5, radius * 0.4))
      : presetPose(preset, center, radius);
    camera.fov = pose.fov;
    camera.position.set(...pose.position);
    camera.updateProjectionMatrix();
    controls?.target.set(...pose.target);
    controls?.update();
    invalidate();
  }, [camera, controls, invalidate, preset, center, radius, focus, resetKey]);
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
 * Read-only 3D view of one variant with its style, in the M7 studio look (ADR 0018): the active
 * floor cut at the user's dollhouse height, the floors below whole, slabs and a plinth, frames
 * in the openings, full-detail furniture (so screenshots and exports match), soft light, shadows
 * and ambient occlusion at the user's quality level. Lazy-loaded with the rest of three.js.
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
  floorId,
  preset = 'isometric',
  focus,
  resetKey = 0,
}: {
  id: string;
  geometry: HomeGeometry;
  layout: HomeScene['variant'];
  assets: ReadonlyMap<string, CatalogAsset>;
  surfaces: SurfaceCatalog;
  label: string;
  link?: CameraLink;
  onReady?: (api: ViewerExports) => void;
  /** Active floor (default: the top one: every floor is shown). */
  floorId?: string | undefined;
  preset?: CameraPreset;
  focus?: [number, number, number] | undefined;
  resetKey?: number;
}) {
  const root = useRef<Group>(null);
  const backdrop = useBackdrop();
  const prefs = useRenderPrefs();
  const resolved = useMemo(() => resolveSurfaces(layout, surfaces), [layout, surfaces]);
  const frame = useMemo(() => studioFrame(geometry, floorId), [geometry, floorId]);
  const { active, floors, center, radius, groundY, lowest } = frame;
  const shown = useMemo(() => new Set(floors.map((f) => f.id)), [floors]);
  const elevation = useMemo(
    () => new Map(geometry.floors.map((f) => [f.id, f.elevation])),
    [geometry],
  );
  const q = qualitySettings(prefs.level);
  const cut = cutHeight(prefs.cut);
  const initial = presetPose(preset, center, radius);

  return (
    <div className="viewer" role="img" aria-label={label}>
      <Canvas
        camera={{ position: initial.position, fov: initial.fov, near: 0.05, far: 500 }}
        dpr={q.dpr}
        frameloop="demand"
        shadows={q.shadows}
        gl={{ preserveDrawingBuffer: true, antialias: true }}
      >
        <Studio
          center={center}
          radius={radius}
          quality={prefs.level}
          backdrop={backdrop}
          groundY={groundY}
        />
        <group ref={root} name="home">
          {floors.map((floor) => (
            <FloorStructure
              key={floor.id}
              geometry={geometry}
              floor={floor}
              finishes={resolved}
              look={{
                cut: floor.id === active.id ? cut : undefined,
                slab: floor.elevation <= lowest + 1e-6 ? PLINTH : SLAB,
                frames: true,
                roof: true,
              }}
            />
          ))}
          {layout.furniture
            .filter((item) => shown.has(item.floorId))
            .map((item) => (
              <group
                key={item.id}
                name={item.label ?? item.assetId}
                // Furniture height is measured from its floor (schema v2).
                position={[
                  item.position.x,
                  (elevation.get(item.floorId) ?? 0) + item.position.y,
                  item.position.z,
                ]}
                rotation-y={item.rotationY}
              >
                <FurnitureModel item={item} asset={assets.get(item.assetId)} lod={false} />
              </group>
            ))}
        </group>
        <OrbitControls makeDefault target={initial.target} maxPolarAngle={Math.PI / 2 - 0.05} />
        <CameraRig
          preset={preset}
          center={center}
          radius={radius}
          focus={focus}
          resetKey={resetKey}
        />
        {link && <CameraSync id={id} link={link} />}
        {onReady && <ExportBridge root={root} onReady={onReady} />}
      </Canvas>
    </div>
  );
}
