import { useGLTF } from '@react-three/drei';
import { Canvas, useThree } from '@react-three/fiber';
import { Suspense, useEffect } from 'react';
import { useSearchParams } from 'react-router';
import { thumbnailParams } from './thumbnail-params';

/**
 * Renders a single catalogue asset on a neutral background for automated thumbnail capture
 * (packages/catalog/scripts/thumbnails.mjs). Same renderer as the editor (ADR 0012).
 * Front of the asset (+Z) faces the camera at a 3/4 angle.
 */
function Asset({ file, size }: { file: string; size: number }) {
  const { scene } = useGLTF(`/catalog/${file}`, false, true);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    invalidate();
    // Signal readiness after the next frame has been drawn.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        document.body.dataset['thumbnailReady'] = 'true';
      }),
    );
  }, [invalidate]);
  return <primitive object={scene} position-y={0} scale={1 / size} />;
}

export function ThumbnailPage() {
  const [params] = useSearchParams();
  const parsed = thumbnailParams(params);
  if (!parsed) return <p role="alert">Invalid asset</p>;
  const { file, size } = parsed;
  return (
    <div style={{ width: 256, height: 256 }} data-testid="thumbnail">
      <Canvas
        camera={{ position: [1.1, 0.9, 1.5], fov: 35 }}
        gl={{ preserveDrawingBuffer: true }}
        frameloop="demand"
        onCreated={({ camera }) => {
          camera.lookAt(0, 0.35, 0);
        }}
      >
        <color attach="background" args={['#f4efe6']} />
        <hemisphereLight args={['#ffffff', '#b9a98f', 1.3]} />
        <directionalLight position={[3, 5, 4]} intensity={1.8} />
        <Suspense fallback={null}>
          <Asset file={file} size={size} />
        </Suspense>
      </Canvas>
    </div>
  );
}

export default ThumbnailPage;
