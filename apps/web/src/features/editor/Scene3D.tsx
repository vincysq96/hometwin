import type { CatalogAsset } from '@hometwin/catalog';
import { roomShapePoints } from '../viewer/walls';
import { updateFurniture } from '@hometwin/editor-core';
import type { FurnitureItem } from '@hometwin/scene-schema';
import {
  Clone,
  Detailed,
  KeyboardControls,
  OrbitControls,
  PointerLockControls,
  TransformControls,
  useGLTF,
  useKeyboardControls,
} from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Component, Suspense, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Shape, Vector2, Vector3, type Group } from 'three';
import { assetUrl } from './catalog';
import { useCatalogIndex, useEditor, useEditorStore } from './context';
import { EYE_HEIGHT, itemBox, LOD_DISTANCE, modelScale, wallBoxes } from './scene3d-math';

class AssetBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function Placeholder({ item, colour }: { item: FurnitureItem; colour: string }) {
  const { size, y } = itemBox(item);
  return (
    <mesh position-y={y}>
      <boxGeometry args={size} />
      <meshStandardMaterial color={colour} transparent opacity={0.75} />
    </mesh>
  );
}

function Model({ url }: { url: string }) {
  const { scene } = useGLTF(url, false, true);
  return <Clone object={scene} />;
}

function FurnitureObject({
  item,
  asset,
  selected,
  colliding,
  register,
}: {
  item: FurnitureItem;
  asset: CatalogAsset | undefined;
  selected: boolean;
  colliding: boolean;
  register: (id: string, g: Group | null) => void;
}) {
  const store = useEditorStore();
  const colour = colliding ? '#d64545' : selected ? '#4a7fd6' : '#b9a98f';
  const placeholder = <Placeholder item={item} colour={colour} />;
  return (
    <group
      ref={(g) => {
        register(item.id, g);
      }}
      position={[item.position.x, item.position.y, item.position.z]}
      rotation-y={item.rotationY}
      onClick={(e) => {
        e.stopPropagation();
        store.getState().select({ kind: 'furniture', id: item.id });
      }}
    >
      {asset ? (
        <AssetBoundary fallback={placeholder}>
          <Suspense fallback={placeholder}>
            <group scale={modelScale(item, asset)}>
              <Detailed distances={[0, LOD_DISTANCE]}>
                <Model url={assetUrl(asset.files.lod0)} />
                <Model url={assetUrl(asset.files.lod1)} />
              </Detailed>
            </group>
          </Suspense>
        </AssetBoundary>
      ) : (
        placeholder
      )}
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

function Walker({ start }: { start: [number, number] }) {
  const camera = useThree((s) => s.camera);
  const [, get] = useKeyboardControls();
  const initialised = useRef(false);
  useFrame((_, dt) => {
    if (!initialised.current) {
      camera.position.set(start[0], EYE_HEIGHT, start[1]);
      initialised.current = true;
    }
    const k = get() as Record<string, boolean>;
    const dir = new Vector3();
    camera.getWorldDirection(dir);
    dir.y = 0;
    dir.normalize();
    const side = new Vector3(-dir.z, 0, dir.x);
    const speed = 1.4 * dt;
    if (k['forward']) camera.position.addScaledVector(dir, speed);
    if (k['back']) camera.position.addScaledVector(dir, -speed);
    if (k['right']) camera.position.addScaledVector(side, speed);
    if (k['left']) camera.position.addScaledVector(side, -speed);
    camera.position.y = EYE_HEIGHT;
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
  const floor = scene.geometry.floors[0];
  const groups = useRef(new Map<string, Group>());
  const [selectedGroup, setSelectedGroup] = useState<Group | null>(null);
  const gesture = useRef(0);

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

  const rooms = useMemo(
    () =>
      floor.rooms.map((r) => ({
        id: r.id,
        shape: new Shape(roomShapePoints(r.outline).map(([x, y]) => new Vector2(x, y))),
      })),
    [floor.rooms],
  );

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

  const cameraPosition: [number, number, number] =
    camera === 'top'
      ? [bounds.cx, bounds.r * 2.6, bounds.cz + 0.01]
      : [bounds.cx + bounds.r, bounds.r * 1.4, bounds.cz + bounds.r * 1.6];

  const canvas = (
    <Canvas
      key={camera}
      camera={{ position: cameraPosition, fov: 50, near: 0.05, far: 500 }}
      dpr={[1, 2]}
      frameloop={camera === 'walk' ? 'always' : 'demand'}
      onPointerMissed={() => {
        store.getState().select(null);
      }}
    >
      <color attach="background" args={['#f4efe6']} />
      <hemisphereLight args={['#ffffff', '#b9a98f', 1.1]} />
      <directionalLight position={[8, 14, 6]} intensity={1.6} />
      {rooms.map((r) => (
        <mesh key={r.id} rotation-x={-Math.PI / 2} position-y={floor.elevation}>
          <shapeGeometry args={[r.shape]} />
          <meshStandardMaterial color="#d8c8ae" />
        </mesh>
      ))}
      {floor.walls.flatMap((w) =>
        wallBoxes(w, floor.openings, floor.elevation).map((b) => (
          <mesh
            key={b.key}
            position={b.position}
            rotation-y={b.rotationY}
            onClick={(e) => {
              e.stopPropagation();
              store.getState().select({ kind: 'wall', id: w.id });
            }}
          >
            <boxGeometry args={b.size} />
            <meshStandardMaterial color={selection?.id === w.id ? '#c9d8f5' : '#fbfaf7'} />
          </mesh>
        )),
      )}
      {scene.variant.furniture.map((item) => (
        <FurnitureObject
          key={item.id}
          item={item}
          asset={catalog.get(item.assetId)}
          selected={item.id === selectedId}
          colliding={collisions.has(item.id)}
          register={register}
        />
      ))}
      <gridHelper args={[60, 60, '#9a8f7d', '#ddd4c4']} position-y={-0.002} />
      {camera === 'walk' ? (
        <Walker start={[bounds.cx, bounds.cz]} />
      ) : (
        <OrbitControls
          makeDefault
          target={[bounds.cx, 0, bounds.cz]}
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
