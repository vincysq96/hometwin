import type { CatalogAsset } from '@hometwin/catalog';
import { createContext, useContext, type ReactNode } from 'react';
import { useStore } from 'zustand';
import type { EditorState, EditorStore } from './store';

const StoreContext = createContext<EditorStore | null>(null);
const CatalogContext = createContext<ReadonlyMap<string, CatalogAsset>>(new Map());

export function EditorProvider({
  store,
  catalog,
  children,
}: {
  store: EditorStore;
  catalog: ReadonlyMap<string, CatalogAsset>;
  children: ReactNode;
}) {
  return (
    <StoreContext.Provider value={store}>
      <CatalogContext.Provider value={catalog}>{children}</CatalogContext.Provider>
    </StoreContext.Provider>
  );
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
