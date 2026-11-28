import type { HomeGeometry } from '@hometwin/scene-schema';
import { OrbitControls } from '@react-three/drei';
import { Canvas } from '@react-three/fiber';
import { useMemo } from 'react';
import { Shape, Vector2 } from 'three';
import { floorBounds, roomShapePoints, wallBoxes } from './walls';

interface Props {
  geometry: HomeGeometry;
  label: string;
}

/** Read-only 3D view of a home's walls and floor. Lazy-loaded: three.js stays out of the main chunk. */
export default function HomeViewer({ geometry, label }: Props) {
  const walls = useMemo(() => wallBoxes(geometry), [geometry]);
  const { center, radius } = useMemo(() => floorBounds(geometry), [geometry]);
  const floor = geometry.floors[0];
  const rooms = useMemo(
    () =>
      floor.rooms.map((room) => ({
        id: room.id,
        shape: new Shape(roomShapePoints(room.outline).map(([x, y]) => new Vector2(x, y))),
      })),
    [floor],
  );

  return (
    <div className="viewer" role="img" aria-label={label}>
      <Canvas
        camera={{
          position: [center[0] + radius * 1.2, radius * 1.6, center[2] + radius * 1.8],
          fov: 45,
        }}
        dpr={[1, 2]}
        frameloop="demand"
      >
        <color attach="background" args={['#f4efe6']} />
        <hemisphereLight args={['#ffffff', '#b9a98f', 1.2]} />
        <directionalLight position={[10, 15, 5]} intensity={1.4} />
        {rooms.map((room) => (
          <mesh key={room.id} rotation-x={-Math.PI / 2} position-y={floor.elevation}>
            <shapeGeometry args={[room.shape]} />
            <meshStandardMaterial color="#d8c8ae" />
          </mesh>
        ))}
        {walls.map((w) => (
          <mesh key={w.id} position={w.position} rotation-y={w.rotationY}>
            <boxGeometry args={w.size} />
            <meshStandardMaterial color="#fbfaf7" />
          </mesh>
        ))}
        <gridHelper
          args={[radius * 4, Math.ceil(radius * 4), '#9a8f7d', '#cfc6b6']}
          position={[center[0], -0.001, center[2]]}
        />
        <OrbitControls target={[center[0], 0, center[2]]} makeDefault enableDamping={false} />
      </Canvas>
    </div>
  );
}
