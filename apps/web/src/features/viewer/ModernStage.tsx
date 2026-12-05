import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import {
  AgXToneMapping,
  CanvasTexture,
  Color,
  Mesh,
  MeshStandardMaterial,
  PMREMGenerator,
  type Material,
  SRGBColorSpace,
  type DirectionalLight,
} from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { guessQuality, qualitySettings, type Quality } from './modern3d';
import { setAutoQuality } from './render-prefs';

/**
 * The M7 studio (ADR 0018): image-based light generated in code (no file to download), filmic
 * tone mapping, a sun with soft shadows fitted to the home, a soft round floor that catches the
 * shadows, and ground-truth ambient occlusion. Everything comes from three.js itself.
 */
export interface StageProps {
  center: [number, number, number];
  radius: number;
  quality: Quality;
  /** Backdrop colour (the page behind the canvas shows through a soft vignette). */
  backdrop: string;
  /** Lowest point of the home (under the plinth). */
  groundY: number;
}

function Environment() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    const pmrem = new PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const env = pmrem.fromScene(room, 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.45;
    return () => {
      scene.environment = null;
      env.dispose();
      room.dispose();
      pmrem.dispose();
    };
  }, [gl, scene]);
  return null;
}

function ToneMapping() {
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    gl.toneMapping = AgXToneMapping;
    gl.toneMappingExposure = 1.05;
    invalidate();
  }, [gl, invalidate]);
  return null;
}

/** A round floor with a soft radial fade into the backdrop. */
function StudioFloor({ radius, y, color }: { radius: number; y: number; color: string }) {
  const texture = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const ctx = c.getContext('2d');
    if (ctx) {
      const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.55, 'rgba(255,255,255,0.9)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 256, 256);
    }
    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace;
    return t;
  }, []);
  const material = useMemo(
    () =>
      new MeshStandardMaterial({
        color: new Color(color).multiplyScalar(0.92),
        alphaMap: texture,
        transparent: true,
        roughness: 1,
        depthWrite: false,
      }),
    [color, texture],
  );
  useEffect(
    () => () => {
      material.dispose();
      texture.dispose();
    },
    [material, texture],
  );
  return (
    <mesh rotation-x={-Math.PI / 2} position-y={y - 0.001} receiveShadow material={material}>
      <circleGeometry args={[radius * 2.2, 96]} />
    </mesh>
  );
}

function Sun({ center, radius, quality }: Omit<StageProps, 'backdrop' | 'groundY'>) {
  const q = qualitySettings(quality);
  return (
    <directionalLight
      // From behind-left, high: shadows fall towards the viewer, where the camera sees them.
      position={[center[0] - radius * 0.9, center[1] + radius * 2.4, center[2] - radius * 0.4]}
      intensity={2.8}
      color="#fff4e6"
      castShadow={q.shadows}
      shadow-mapSize-width={q.shadowMapSize || 512}
      shadow-mapSize-height={q.shadowMapSize || 512}
      shadow-bias={-0.0004}
      shadow-normalBias={0.02}
      shadow-radius={6}
      shadow-camera-left={-radius * 1.4}
      shadow-camera-right={radius * 1.4}
      shadow-camera-top={radius * 1.4}
      shadow-camera-bottom={-radius * 1.4}
      shadow-camera-near={0.5}
      shadow-camera-far={radius * 6}
      ref={(l: DirectionalLight | null) => {
        if (l) {
          l.target.position.set(...center);
          l.target.updateMatrixWorld();
        }
      }}
    />
  );
}

/** Renders through GTAO + output pass instead of the default render (priority 1 in useFrame). */
function AmbientOcclusion({ radius }: { radius: number }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const composer = useMemo(() => {
    const c = new EffectComposer(gl);
    c.addPass(new RenderPass(scene, camera));
    const ao = new GTAOPass(scene, camera, size.width, size.height);
    ao.updateGtaoMaterial({ radius: Math.max(0.25, radius * 0.06), scale: 1, distanceExponent: 1 });
    ao.blendIntensity = 0.85;
    c.addPass(ao);
    c.addPass(new OutputPass());
    return c;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- size handled below
  }, [gl, scene, camera, radius]);
  useEffect(() => {
    composer.setPixelRatio(gl.getPixelRatio());
    composer.setSize(size.width, size.height);
  }, [composer, gl, size]);
  useEffect(
    () => () => {
      composer.dispose();
    },
    [composer],
  );
  useFrame(() => {
    composer.render();
  }, 1);
  return null;
}

/**
 * Everything around the home in every 3D view (M7): background, light, shadows, studio floor,
 * ambient occlusion, and the GPU probe that picks the automatic quality.
 */
export function Studio({ center, radius, quality, backdrop, groundY }: StageProps) {
  const q = qualitySettings(quality);
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    gl.shadowMap.enabled = q.shadows;
    scene.background = new Color(backdrop);
    invalidate();
  }, [gl, scene, invalidate, q.shadows, backdrop]);
  return (
    <>
      <Environment />
      <ToneMapping />
      <hemisphereLight args={['#ffffff', '#d9d2c5', 0.35]} />
      <Sun center={center} radius={radius} quality={quality} />
      <StudioFloor radius={radius} y={groundY} color={backdrop} />
      <ShadowFlags enabled={q.shadows} />
      <GpuProbe />
      {q.ambientOcclusion && <AmbientOcclusion radius={radius} />}
    </>
  );
}

/** Models load asynchronously: shadow flags are applied to new meshes before each frame.
 *  Transparent meshes (glass, gizmos) neither cast nor receive. */
function ShadowFlags({ enabled }: { enabled: boolean }) {
  useFrame(({ scene }) => {
    scene.getObjectByName('home')?.traverse((o) => {
      if (o instanceof Mesh) {
        const transparent = (o.material as Material).transparent;
        o.castShadow = enabled && !transparent;
        o.receiveShadow = enabled && !transparent;
      }
    });
  });
  return null;
}

function GpuProbe() {
  const info = useGpuInfo();
  useEffect(() => {
    setAutoQuality(guessQuality(info.renderer, info.maxTextureSize));
  }, [info]);
  return null;
}

/** Reads the GPU name (when the browser exposes it) to pick a starting quality. */
export function useGpuInfo(): { renderer: string | undefined; maxTextureSize: number } {
  const gl = useThree((s) => s.gl);
  return useMemo(() => {
    const ctx = gl.getContext();
    const ext = ctx.getExtension('WEBGL_debug_renderer_info');
    const renderer = ext
      ? (ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL) as string)
      : (ctx.getParameter(ctx.RENDERER) as string);
    return { renderer, maxTextureSize: ctx.getParameter(ctx.MAX_TEXTURE_SIZE) as number };
  }, [gl]);
}
