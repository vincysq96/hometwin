import type { CatalogAsset } from '@hometwin/catalog';
import { createContext, useContext, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { EMPTY_SURFACES, type SurfaceCatalog } from '../viewer/surfaces';
import type { EditorState, EditorStore } from './store';

const StoreContext = createContext<EditorStore | null>(null);
const CatalogContext = createContext<ReadonlyMap<string, CatalogAsset>>(new Map());
const SurfacesContext = createContext<SurfaceCatalog>(EMPTY_SURFACES);

export function EditorProvider({
  store,
  catalog,
  surfaces = EMPTY_SURFACES,
  children,
}: {
  store: EditorStore;
  catalog: ReadonlyMap<string, CatalogAsset>;
  surfaces?: SurfaceCatalog;
  children: ReactNode;
}) {
  return (
    <StoreContext.Provider value={store}>
      <CatalogContext.Provider value={catalog}>
        <SurfacesContext.Provider value={surfaces}>{children}</SurfacesContext.Provider>
      </CatalogContext.Provider>
    </StoreContext.Provider>
  );
}

/** Materials and styles of the catalogue (M4). */
export function useSurfaceCatalog(): SurfaceCatalog {
  return useContext(SurfacesContext);
}

export function useEditorStore(): EditorStore {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useEditor must be used inside <EditorProvider>');
  return store;
}

export function useEditor<T>(selector: (s: EditorState) => T): T {
  return useStore(useEditorStore(), selector);
}

export function useCatalogIndex(): ReadonlyMap<string, CatalogAsset> {
  return useContext(CatalogContext);
}
