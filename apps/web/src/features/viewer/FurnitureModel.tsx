import type { CatalogAsset } from '@hometwin/catalog';
import type { FurnitureItem } from '@hometwin/scene-schema';
import { Clone, Detailed, useGLTF } from '@react-three/drei';
import { Component, Suspense, type ReactNode } from 'react';
import { assetUrl } from '../editor/catalog';
import { itemBox, LOD_DISTANCE, modelScale } from '../editor/scene3d-math';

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

export function Placeholder({ item, colour }: { item: FurnitureItem; colour: string }) {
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

/**
 * The catalogue model of a piece at its stored size (a dimensioned box while loading, on error or
 * for unknown assets). `lod: false` always uses the full model (exports, screenshots).
 */
export function FurnitureModel({
  item,
  asset,
  colour = '#b9a98f',
  lod = true,
}: {
  item: FurnitureItem;
  asset: CatalogAsset | undefined;
  colour?: string;
  lod?: boolean;
}) {
  const placeholder = <Placeholder item={item} colour={colour} />;
  if (!asset) return placeholder;
  return (
    <AssetBoundary fallback={placeholder}>
      <Suspense fallback={placeholder}>
        <group scale={modelScale(item, asset)}>
          {lod ? (
            <Detailed distances={[0, LOD_DISTANCE]}>
              <Model url={assetUrl(asset.files.lod0)} />
              <Model url={assetUrl(asset.files.lod1)} />
            </Detailed>
          ) : (
            <Model url={assetUrl(asset.files.lod0)} />
          )}
        </group>
      </Suspense>
    </AssetBoundary>
  );
}
