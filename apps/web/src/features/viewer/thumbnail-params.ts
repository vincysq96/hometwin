const FILE = /^[a-z0-9-]+\/lod0\.glb$/;

/** Validates the /thumbnail query: only catalogue LOD0 paths, positive bounded size. */
export function thumbnailParams(
  params: URLSearchParams,
): { file: string; size: number } | undefined {
  const file = params.get('file') ?? '';
  const size = Number(params.get('size') ?? '1');
  if (!FILE.test(file) || !Number.isFinite(size) || size <= 0 || size > 20) return undefined;
  return { file, size };
}
