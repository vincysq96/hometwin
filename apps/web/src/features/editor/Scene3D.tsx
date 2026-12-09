import type { CatalogAsset } from '@hometwin/catalog';
import { updateFurniture, walkStep, type WalkState } from '@hometwin/editor-core';
import type { FurnitureItem } from '@hometwin/scene-schema';
import {
  KeyboardControls,
  OrbitControls,
  PointerLockControls,
  TransformControls,
  useKeyboardControls,
} from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Vector3, type Group } from 'three';
import { FurnitureModel } from '../viewer/FurnitureModel';
import { resolveSurfaces } from '../viewer/surfaces';
import { FloorStructure } from '../viewer/StructureMeshes';
import { useBackdrop } from '../design/theme';
import { qualitySettings } from '../viewer/modern3d';
import { Studio } from '../viewer/ModernStage';
import { cutHeight, useRenderPrefs } from '../viewer/render-prefs';
import { PLINTH, presetPose, SLAB } from '../viewer/studio-frame';
import { useCatalogIndex, useEditor, useEditorStore, useSurfaceCatalog } from './context';
import { EYE_HEIGHT, itemBox } from './scene3d-math';

function FurnitureObject({
  item,
  elevation,
  asset,
  selected,
  colliding,
  register,
}: {
  item: FurnitureItem;
  /** Level of the item's floor: furniture height is measured from it (schema v2). */
  elevation: number;
  asset: CatalogAsset | undefined;
  selected: boolean;
  colliding: boolean;
  register: (id: string, g: Group | null) => void;
}) {
  const store = useEditorStore();
  const colour = colliding ? '#d64545' : selected ? '#4a7fd6' : '#b9a98f';
  return (
    <group
      ref={(g) => {
        register(item.id, g);
      }}
      position={[item.position.x, elevation + item.position.y, item.position.z]}
      rotation-y={item.rotationY}
      onClick={(e) => {
        e.stopPropagation();
        store.getState().select({ kind: 'furniture', id: item.id });
      }}
    >
      <FurnitureModel item={item} asset={asset} colour={colour} />
      {(selected || colliding) && asset && (
        <mesh position-y={itemBox(item).y}>
          <boxGeometry args={itemBox(item).size} />
          <meshBasicMaterial color={colour} wireframe />
        </mesh>
      )}
    </group>
  );
}

const WALK_KEYS = [
  { name: 'forward', keys: ['KeyW', 'ArrowUp'] },
  { name: 'back', keys: ['KeyS', 'ArrowDown'] },
  { name: 'left', keys: ['KeyA', 'ArrowLeft'] },
  { name: 'right', keys: ['KeyD', 'ArrowRight'] },
];

/**
 * Walk mode (M10): the camera moves on the plan through `walkStep`, which follows stair steps,
 * changes floor at the top or bottom of a stair (the active floor follows, so the floor above
 * appears) and stops at walls except through doors.
 */
function Walker({
  start,
  floorId,
  floorY,
}: {
  start: [number, number];
  floorId: string;
  floorY: number;
}) {
  const camera = useThree((s) => s.camera);
  const store = useEditorStore();
  const [, get] = useKeyboardControls();
  const walk = useRef<WalkState | null>(null);
  useFrame((_, dt) => {
    if (!walk.current) {
      walk.current = { floorId, position: { x: start[0], z: start[1] }, feet: floorY };
      camera.position.set(start[0], floorY + EYE_HEIGHT, start[1]);
    }
    const k = get() as Record<string, boolean>;
    const dir = new Vector3();
    camera.getWorldDirection(dir);
    dir.y = 0;
    dir.normalize();
    const side = new Vector3(-dir.z, 0, dir.x);
    const speed = 1.4 * Math.min(dt, 0.1);
    const move = new Vector3();
    if (k['forward']) move.addScaledVector(dir, speed);
    if (k['back']) move.addScaledVector(dir, -speed);
    if (k['right']) move.addScaledVector(side, speed);
    if (k['left']) move.addScaledVector(side, -speed);
    const state = store.getState();
    let w = walk.current;
    if (move.lengthSq() > 0) {
      const from = w.position;
      w = walkStep(state.history.present, w, { x: from.x + move.x, z: from.z + move.z });
      // Slide along a wall when the straight move is blocked.
      if (w === walk.current)
        w = walkStep(state.history.present, w, { x: from.x + move.x, z: from.z });
      if (w === walk.current)
        w = walkStep(state.history.present, w, { x: from.x, z: from.z + move.z });
      walk.current = w;
      if (w.floorId !== state.floorId) state.setFloor(w.floorId);
    }
    camera.position.x = w.position.x;
    camera.position.z = w.position.z;
    // Eyes follow the ground smoothly (a step is about 18 cm).
    const target = w.feet + EYE_HEIGHT;
    camera.position.y += (target - camera.position.y) * Math.min(1, dt * 12);
  });
  return <PointerLockControls />;
}

export default function Scene3D() {
  const { t } = useTranslation();
  const store = useEditorStore();
  const scene = useEditor((s) => s.history.present);
  const selection = useEditor((s) => s.selection);
  const collisions = useEditor((s) => s.collisions);
  const camera = useEditor((s) => s.camera);
  const catalog = useCatalogIndex();
  const surfaceCatalog = useSurfaceCatalog();
  const surfaces = useMemo(
    () => resolveSurfaces(scene.variant, surfaceCatalog),
    [scene.variant, surfaceCatalog],
  );
  const floorId = useEditor((s) => s.floorId);
  const floor = scene.geometry.floors.find((f) => f.id === floorId) ?? scene.geometry.floors[0];
  // The active floor and those below it (the floors above would hide it).
  const shown = scene.geometry.floors.filter((f) => f.elevation <= floor.elevation + 1e-6);
  const shownIds = new Set(shown.map((f) => f.id));
  const elevationOf = new Map(scene.geometry.floors.map((f) => [f.id, f.elevation]));
  const groups = useRef(new Map<string, Group>());
  const [selectedGroup, setSelectedGroup] = useState<Group | null>(null);
  const gesture = useRef(0);
  const backdrop = useBackdrop();
  const prefs = useRenderPrefs();
  const quality = qualitySettings(prefs.level);
  // Dollhouse cut on the active floor, except when walking inside it (ADR 0018).
  const cut = camera === 'walk' ? undefined : cutHeight(prefs.cut);
  const lowest = Math.min(...scene.geometry.floors.map((f) => f.elevation));

  const bounds = useMemo(() => {
    const xs = floor.walls.flatMap((w) => [w.start.x, w.end.x]);
    const zs = floor.walls.flatMap((w) => [w.start.z, w.end.z]);
    if (!xs.length) return { cx: 0, cz: 0, r: 6 };
    const [minX, maxX, minZ, maxZ] = [
      Math.min(...xs),
      Math.max(...xs),
      Math.min(...zs),
      Math.max(...zs),
    ];
    return {
      cx: (minX + maxX) / 2,
      cz: (minZ + maxZ) / 2,
      r: Math.max(Math.hypot(maxX - minX, maxZ - minZ) / 2, 2),
    };
  }, [floor.walls]);

  const selectedId = selection?.kind === 'furniture' ? selection.id : undefined;
  const selectedItem = scene.variant.furniture.find((f) => f.id === selectedId);

  const register = (id: string, g: Group | null) => {
    if (g) groups.current.set(id, g);
    else groups.current.delete(id);
    if (id === selectedId && g !== selectedGroup) setSelectedGroup(g);
  };

  const commitTransform = () => {
    if (!selectedGroup || !selectedItem) return;
    store.getState().dispatch(
      updateFurniture(
        selectedItem.id,
        {
          position: {
            x: selectedGroup.position.x,
            y: selectedItem.position.y,
            z: selectedGroup.position.z,
          },
          rotationY: selectedGroup.rotation.y,
        },
        `gizmo-${selectedItem.id}-${gesture.current}`,
      ),
    );
  };

  // Orbit starts from the isometric studio pose; top looks straight down.
  const iso = presetPose('isometric', [bounds.cx, floor.elevation, bounds.cz], bounds.r);
  const cameraPosition: [number, number, number] =
    camera === 'top'
      ? [bounds.cx, floor.elevation + bounds.r * 2.6, bounds.cz + 0.01]
      : iso.position;

  const canvas = (
    <Canvas
      key={camera}
      camera={{
        position: cameraPosition,
        fov: camera === 'orbit' ? iso.fov : 50,
        near: 0.05,
        far: 500,
      }}
      dpr={quality.dpr}
      shadows={quality.shadows}
      frameloop={camera === 'walk' ? 'always' : 'demand'}
      onPointerMissed={() => {
        store.getState().select(null);
      }}
    >
      <Studio
        center={[bounds.cx, floor.elevation + 0.6, bounds.cz]}
        radius={bounds.r}
        quality={prefs.level}
        backdrop={backdrop}
        groundY={lowest - PLINTH}
      />
      <group name="home">
        {shown.map((f) => (
          <FloorStructure
            key={f.id}
            geometry={scene.geometry}
            floor={f}
            finishes={surfaces}
            look={{
              cut: f.id === floor.id ? cut : undefined,
              slab: f.elevation <= lowest + 1e-6 ? PLINTH : SLAB,
              frames: true,
              roof: true,
            }}
            wallHighlight={(id) => (selection?.id === id ? '#c9d8f5' : undefined)}
            onWallClick={
              f.id === floor.id
                ? (id, e) => {
                    e.stopPropagation();
                    store.getState().select({ kind: 'wall', id });
                  }
                : undefined
            }
          />
        ))}
        {scene.variant.furniture
          .filter((item) => shownIds.has(item.floorId))
          .map((item) => (
            <FurnitureObject
              key={item.id}
              item={item}
              elevation={elevationOf.get(item.floorId) ?? 0}
              asset={catalog.get(item.assetId)}
              selected={item.id === selectedId}
              colliding={collisions.has(item.id)}
              register={register}
            />
          ))}
      </group>
      {camera === 'walk' ? (
        <Walker start={[bounds.cx, bounds.cz]} floorId={floor.id} floorY={floor.elevation} />
      ) : (
        <OrbitControls
          makeDefault
          target={[bounds.cx, floor.elevation, bounds.cz]}
          enableRotate={camera === 'orbit'}
          maxPolarAngle={Math.PI / 2 - 0.05}
        />
      )}
      {camera !== 'walk' && selectedGroup && selectedItem && !selectedItem.locked && (
        <>
          <TransformControls
            object={selectedGroup}
            mode="translate"
            showY={false}
            onMouseDown={() => {
              gesture.current += 1;
            }}
            onObjectChange={commitTransform}
            onMouseUp={() => {
              store.getState().endGesture();
            }}
          />
          <TransformControls
            object={selectedGroup}
            mode="rotate"
            showX={false}
            showZ={false}
            onMouseDown={() => {
              gesture.current += 1;
            }}
            onObjectChange={commitTransform}
            onMouseUp={() => {
              store.getState().endGesture();
            }}
          />
        </>
      )}
    </Canvas>
  );

  return (
    <div className="scene3d" role="img" aria-label={t('editor.scene3d')}>
      {camera === 'walk' ? <KeyboardControls map={WALK_KEYS}>{canvas}</KeyboardControls> : canvas}
    </div>
  );
}
