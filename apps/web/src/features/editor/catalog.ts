import { parseCatalog, type Catalog } from '@hometwin/catalog';
import { useQuery } from '@tanstack/react-query';

export const CATALOG_BASE = '/catalog/';

export async function fetchCatalog(fetcher: typeof fetch = fetch): Promise<Catalog> {
  const res = await fetcher(`${CATALOG_BASE}catalog.json`);
  if (!res.ok) throw new Error(`Catalogue unavailable (HTTP ${res.status})`);
  return parseCatalog(await res.json());
}

export function useCatalog() {
  return useQuery({ queryKey: ['catalog'], queryFn: () => fetchCatalog(), staleTime: Infinity });
}

export const assetUrl = (path: string): string => `${CATALOG_BASE}${path}`;
