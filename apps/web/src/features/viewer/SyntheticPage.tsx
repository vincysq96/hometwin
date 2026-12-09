import { useEffect, useRef } from 'react';
import {
  AmbientLight,
  BoxGeometry,
  CanvasTexture,
  DirectionalLight,
  Euler,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  RepeatWrapping,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
  type Texture,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { parseSyntheticSpec, type SyntheticSpec } from './synthetic-spec';

/**
 * Renders one synthetic room photo for the M2 ground-truth dataset
 * (apps/worker/datasets/synthetic). The spec is injected by the Playwright driver as
 * window.__HOMETWIN_SYNTH__; the page signals completion with body[data-synth-ready].
 * Coordinates: room spans x∈[0,w], y∈[0,h], z∈[0,d] (ADR 0003, Y-up).
 */

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function canvasTexture(
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
  size = 512,
): Texture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  draw(ctx, size);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

function woodFloor(r: () => number): Texture {
  const hue = 25 + r() * 15;
  return canvasTexture((ctx, s) => {
    const planks = 8;
    for (let i = 0; i < planks; i++) {
      const l = 35 + r() * 25;
      ctx.fillStyle = `hsl(${hue}, ${40 + r() * 20}%, ${l}%)`;
      ctx.fillRect(0, (i * s) / planks, s, s / planks);
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.strokeRect(0, (i * s) / planks, s, s / planks);
      for (let k = 0; k < 30; k++) {
        ctx.strokeStyle = `rgba(0,0,0,${0.05 + r() * 0.1})`;
        const y = (i * s) / planks + r() * (s / planks);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.bezierCurveTo(s / 3, y + r() * 4 - 2, (2 * s) / 3, y + r() * 4 - 2, s, y);
        ctx.stroke();
      }
    }
  });
}

function plaster(r: () => number, base: [number, number, number]): Texture {
  return canvasTexture((ctx, s) => {
    ctx.fillStyle = `rgb(${base.join(',')})`;
    ctx.fillRect(0, 0, s, s);
    for (let k = 0; k < 4000; k++) {
      const v = Math.floor(r() * 30) - 15;
      ctx.fillStyle = `rgba(${base[0] + v},${base[1] + v},${base[2] + v},0.25)`;
      ctx.fillRect(r() * s, r() * s, 2, 2);
    }
  });
}

async function render(spec: SyntheticSpec, canvas: HTMLCanvasElement): Promise<void> {
  const r = rng(spec.seed);
  const { w, d, h } = spec.room;
  const scene = new Scene();
  const renderer = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(spec.width, spec.height, false);
  renderer.outputColorSpace = SRGBColorSpace;

  const wallColour: [number, number, number] = [
    200 + Math.floor(r() * 50),
    195 + Math.floor(r() * 50),
    185 + Math.floor(r() * 50),
  ];
  const floorTex = woodFloor(r);
  floorTex.repeat.set(w / 2, d / 2);
  const wallTex = plaster(r, wallColour);
  wallTex.repeat.set(2, 1);
  const ceilTex = plaster(r, [240, 240, 236]);

  const t = 0.1;
  const slab = (
    sx: number,
    sy: number,
    sz: number,
    x: number,
    y: number,
    z: number,
    map: Texture,
  ) => {
    const m = new Mesh(
      new BoxGeometry(sx, sy, sz),
      new MeshStandardMaterial({ map, roughness: 0.9 }),
    );
    m.position.set(x, y, z);
    scene.add(m);
  };
  slab(w + 2 * t, t, d + 2 * t, w / 2, -t / 2, d / 2, floorTex); // floor top at y=0
  slab(w + 2 * t, t, d + 2 * t, w / 2, h + t / 2, d / 2, ceilTex); // ceiling at y=h
  slab(w + 2 * t, h, t, w / 2, h / 2, -t / 2, wallTex); // north wall face at z=0
  slab(w + 2 * t, h, t, w / 2, h / 2, d + t / 2, wallTex); // south wall face at z=d
  slab(t, h, d, -t / 2, h / 2, d / 2, wallTex); // west wall face at x=0
  slab(t, h, d, w + t / 2, h / 2, d / 2, wallTex); // east wall face at x=w

  scene.add(new HemisphereLight(0xffffff, 0x9a8a70, 1.4));
  scene.add(new AmbientLight(0xffffff, 0.25));
  const sun = new DirectionalLight(0xffffff, 1.2);
  sun.position.set(w * r(), h * 0.9, d * r());
  scene.add(sun);

  if (spec.furniture.length) {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    await Promise.all(
      spec.furniture.map(async (f) => {
        const gltf = await loader.loadAsync(`/catalog/${f.assetId}/lod0.glb`);
        const g = new Group();
        g.add(gltf.scene);
        g.position.set(f.position[0], f.position[1], f.position[2]); // wall pieces at their height (M10)
        g.rotation.y = f.rotationY;
        scene.add(g);
      }),
    );
  }

  const cam = new PerspectiveCamera(spec.camera.fovY, spec.width / spec.height, 0.05, 100);
  cam.position.set(...spec.camera.position);
  // Yaw about +Y, then pitch about the camera's X, then roll about its view axis (YXZ order).
  cam.rotation.copy(new Euler(spec.camera.pitch, spec.camera.yaw, spec.camera.roll, 'YXZ'));
  cam.updateProjectionMatrix();
  renderer.render(scene, cam);
}

export function SyntheticPage() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const raw = (window as unknown as { __HOMETWIN_SYNTH__?: unknown }).__HOMETWIN_SYNTH__;
    const canvas = ref.current;
    if (!canvas || raw === undefined) return;
    const spec = parseSyntheticSpec(raw);
    void render(spec, canvas).then(
      () => {
        document.body.dataset['synthReady'] = 'true';
      },
      (err: unknown) => {
        document.body.dataset['synthError'] = String(err);
      },
    );
  }, []);
  return <canvas ref={ref} data-testid="synthetic" />;
}

export default SyntheticPage;
