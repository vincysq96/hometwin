import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { lazy, Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  createBrowserRouter,
  createMemoryRouter,
  RouterProvider,
  useRouteError,
  type RouteObject,
} from 'react-router';
import { ApiError } from '../lib/api';
import { HomesPage } from '../features/homes/HomesPage';
import { Layout } from './Layout';

// Route-level split: schema validation and the 3D stack load only when the demo is opened.
const DemoPage = lazy(() =>
  import('../features/viewer/DemoPage').then((m) => ({ default: m.DemoPage })),
);

/** Route error boundary: a friendly message (with the server correlation id when known). */
function RouteError() {
  const { t } = useTranslation();
  const error = useRouteError();
  const id = error instanceof ApiError ? error.correlationId : undefined;
  return (
    <section role="alert">
      <h1>{t('errors.generic')}</h1>
      {id && <p>{t('errors.reference', { id })}</p>}
    </section>
  );
}

const ComparePage = lazy(() => import('../features/viewer/ComparePage'));
const EditorPage = lazy(() => import('../features/editor/EditorPage'));
const ThumbnailPage = lazy(() => import('../features/viewer/ThumbnailPage'));
const SyntheticPage = lazy(() => import('../features/viewer/SyntheticPage'));
const StartPage = lazy(() => import('../features/start/StartPage'));

function NotFound() {
  const { t } = useTranslation();
  return <h1>{t('errors.notFound')}</h1>;
}

export const routes: RouteObject[] = [
  {
    // Bare page used by the synthetic dataset renderer (apps/worker/datasets/synthetic).
    path: '/synthetic',
    element: (
      <Suspense fallback={null}>
        <SyntheticPage />
      </Suspense>
    ),
  },
  {
    // Bare page (no layout) used by the catalogue thumbnail renderer.
    path: '/thumbnail',
    element: (
      <Suspense fallback={null}>
        <ThumbnailPage />
      </Suspense>
    ),
  },
  {
    element: <Layout />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <HomesPage /> },
      {
        path: 'demo',
        element: (
          <Suspense fallback={<p aria-busy="true">…</p>}>
            <DemoPage />
          </Suspense>
        ),
      },
      {
        path: 'start',
        element: (
          <Suspense fallback={<p aria-busy="true">…</p>}>
            <StartPage />
          </Suspense>
        ),
      },
      {
        path: 'homes/:homeId',
        element: (
          <Suspense fallback={<p aria-busy="true">…</p>}>
            <EditorPage />
          </Suspense>
        ),
      },
      {
        path: 'homes/:homeId/compare',
        element: (
          <Suspense fallback={<p aria-busy="true">…</p>}>
            <ComparePage />
          </Suspense>
        ),
      },
      { path: '*', element: <NotFound /> },
    ],
  },
];

export function makeQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
  });
}

export function App({
  queryClient = makeQueryClient(),
  initialPath,
}: {
  queryClient?: QueryClient;
  /** Tests render with an in-memory router at this path. */
  initialPath?: string;
}) {
  const [router] = useState(() =>
    initialPath
      ? createMemoryRouter(routes, { initialEntries: [initialPath] })
      : createBrowserRouter(routes),
  );
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}
