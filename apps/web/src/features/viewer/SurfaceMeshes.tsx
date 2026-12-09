import type { CatalogMaterial, Style } from '@hometwin/catalog';
import { useThree, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import {
  BoxGeometry,
  MeshStandardMaterial,
  NoColorSpace,
  RepeatWrapping,
  Vector2,
  ShapeGeometry,
  SRGBColorSpace,
  TextureLoader,
  type BufferGeometry,
  type Shape,
  type Texture,
} from 'three';
import { assetUrl } from '../editor/catalog';
import { DEFAULT_FLOOR_COLOR, DEFAULT_WALL_COLOR, uvRepeat } from './surfaces';

// Textures are shared by every mesh and every canvas (compare view): one download per material.
const textures = new Map<string, Texture>();
const loader = new TextureLoader();

function texture(path: string, onLoad: () => void, colour = true): Texture {
  const url = assetUrl(path);
  let t = textures.get(url);
  if (!t) {
    t = loader.load(url, onLoad);
    // Colour maps are sRGB; roughness and normal maps hold data (linear).
    t.colorSpace = colour ? SRGBColorSpace : NoColorSpace;
    t.wrapS = t.wrapT = RepeatWrapping;
    t.anisotropy = 4;
    textures.set(url, t);
  }
  return t;
}

/** A standard material for a catalogue finish (texture at real scale, or a paint colour). */
export function useFinish(
  material: CatalogMaterial | undefined,
  fallback: string,
  highlight?: string,
) {
  const invalidate = useThree((s) => s.invalidate);
  const finish = useMemo(() => {
    if (highlight) return new MeshStandardMaterial({ color: highlight });
    if (material?.texture) {
      // M7: roughness and normal maps when the catalogue has them (ADR 0018).
      return new MeshStandardMaterial({
        map: texture(material.texture, invalidate),
        roughness: material.roughnessMap ? 1 : 0.85,
        ...(material.roughnessMap
          ? { roughnessMap: texture(material.roughnessMap, invalidate, false) }
          : {}),
        ...(material.normalMap
          ? {
              normalMap: texture(material.normalMap, invalidate, false),
              normalScale: new Vector2(0.6, 0.6),
            }
          : {}),
      });
    }
    return new MeshStandardMaterial({ color: material?.color ?? fallback, roughness: 0.9 });
  }, [material, fallback, highlight, invalidate]);
  useEffect(
    () => () => {
      finish.dispose();
    },
    [finish],
  );
  return finish;
}

export function scaleUv(geometry: BufferGeometry, su: number, sv: number): BufferGeometry {
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  uv.needsUpdate = true;
  return geometry;
}

export function FloorMesh({
  shape,
  elevation,
  material,
}: {
  shape: Shape;
  elevation: number;
  material: CatalogMaterial | undefined;
}) {
  // ShapeGeometry UVs are the shape coordinates, i.e. metres: divide by the tile size.
  const geometry = useMemo(() => {
    const [su] = uvRepeat(material, 1, 1);
    return scaleUv(new ShapeGeometry(shape), su, su);
  }, [shape, material]);
  useEffect(
    () => () => {
      geometry.dispose();
    },
    [geometry],
  );
  const finish = useFinish(material, DEFAULT_FLOOR_COLOR);
  return (
    <mesh
      geometry={geometry}
      material={finish}
      rotation-x={-Math.PI / 2}
      position-y={elevation}
      name="floor"
    />
  );
}

export function WallMesh({
  position,
  rotationY,
  size,
  material,
  highlight,
  onClick,
}: {
  position: [number, number, number];
  rotationY: number;
  size: [number, number, number];
  material: CatalogMaterial | undefined;
  highlight?: string | undefined;
  onClick?: (e: ThreeEvent<MouseEvent>) => void;
}) {
  const [w, h, d] = size;
  const geometry = useMemo(() => {
    const [su, sv] = uvRepeat(material, w, h);
    return scaleUv(new BoxGeometry(w, h, d), su, sv);
  }, [w, h, d, material]);
  useEffect(
    () => () => {
      geometry.dispose();
    },
    [geometry],
  );
  const finish = useFinish(material, DEFAULT_WALL_COLOR, highlight);
  return (
    <mesh
      geometry={geometry}
      material={finish}
      position={position}
      rotation-y={rotationY}
      onClick={onClick}
      name="wall"
    />
  );
}

export function StyleLights({ lighting }: { lighting: Style['lighting'] }) {
  return (
    <>
      <color attach="background" args={[lighting.background]} />
      <hemisphereLight args={[lighting.sky, lighting.ground, lighting.ambient]} />
      <directionalLight
        position={[8, 14, 6]}
        color={lighting.sun}
        intensity={lighting.sunIntensity}
      />
    </>
  );
}
