import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from 'i18next';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient } from '../lib/api';
import { App, makeQueryClient } from './App';

// The 3D viewer needs WebGL, which jsdom lacks; its pure logic is unit-tested separately.
vi.mock('../features/viewer/StyledViewer', () => ({
  default: ({ label }: { label: string }) => <div role="img" aria-label={label} />,
}));

interface Home {
  id: string;
  name: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

let signedIn = false;
let homes: Home[] = [];
const requests: Request[] = [];

function json(body: unknown, status = 200, type = 'application/json') {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': type } });
}

async function fakeApi(input: Request): Promise<Response> {
  requests.push(input.clone());
  const { pathname } = new URL(input.url);
  if (pathname === '/api/auth/session') {
    return signedIn
      ? json({ authenticated: true, user: { id: 'u1', displayName: 'Ada' }, csrfToken: 'csrf-123' })
      : json({ authenticated: false });
  }
  if (pathname === '/api/v1/homes' && input.method === 'GET') return json(homes);
  if (pathname === '/api/v1/homes' && input.method === 'POST') {
    const { name } = (await input.json()) as { name: string };
    const home = {
      id: `h${homes.length + 1}`,
      name,
      version: 1,
      createdAt: '2026-11-28T10:00:00Z',
      updatedAt: '2026-11-28T10:00:00Z',
    };
    homes = [...homes, home];
    return json(home, 201);
  }
  if (pathname === '/api/auth/logout') return json({ logoutUrl: 'https://idp/logout' });
  return json({ title: 'Not Found', status: 404 }, 404, 'application/problem+json');
}

beforeAll(() => {
  configureApiClient();
});

beforeEach(async () => {
  signedIn = false;
  homes = [];
  requests.length = 0;
  vi.stubGlobal('fetch', vi.fn(fakeApi));
  await i18n.changeLanguage('en');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const renderApp = (path = '/') =>
  render(<App queryClient={makeQueryClient()} initialPath={path} />);

describe('signed out', () => {
  it('shows the landing page with a server-side login link', async () => {
    renderApp();
    const link = await screen.findByRole('link', { name: 'Sign in' });
    expect(link).toHaveAttribute('href', '/api/auth/login?returnTo=%2F');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('reports a failed login', async () => {
    renderApp('/?authError=1');
    expect(await screen.findByRole('alert')).toHaveTextContent('Sign-in failed');
  });

  it('switches language to Italian', async () => {
    renderApp();
    await screen.findByRole('link', { name: 'Sign in' });
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'it');
    expect(await screen.findByRole('link', { name: 'Accedi' })).toBeInTheDocument();
  });
});

describe('signed in', () => {
  beforeEach(() => {
    signedIn = true;
  });

  it('lists homes and creates one with the CSRF token', async () => {
    homes = [
      {
        id: 'h0',
        name: 'Seaside flat',
        version: 1,
        createdAt: '2026-01-02T00:00:00Z',
        updatedAt: '2026-01-02T00:00:00Z',
      },
    ];
    renderApp();
    expect(await screen.findByText('Signed in as Ada')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Seaside flat' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'New home' }));
    const dialog = await screen.findByRole('dialog', { name: 'Create a home' });
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Mountain hut');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create' }));

    expect(await screen.findByRole('heading', { name: 'Mountain hut' })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    const post = requests.find((r) => r.method === 'POST' && r.url.endsWith('/api/v1/homes'));
    expect(post?.headers.get('X-CSRF-Token')).toBe('csrf-123');
  });

  it('signs out through the API and follows the provider logout URL', async () => {
    const navigate = vi.fn();
    const { Layout } = await import('./Layout');
    const { QueryClientProvider } = await import('@tanstack/react-query');
    const { createMemoryRouter, RouterProvider } = await import('react-router');
    const router = createMemoryRouter([{ path: '/', element: <Layout navigate={navigate} /> }]);
    render(
      <QueryClientProvider client={makeQueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    await waitFor(() => {
      expect(navigate).toHaveBeenCalledWith('https://idp/logout');
    });
    const post = requests.find((r) => r.url.endsWith('/api/auth/logout'));
    expect(post?.headers.get('X-CSRF-Token')).toBe('csrf-123');
  });

  it('shows the empty state', async () => {
    renderApp();
    expect(await screen.findByText('You have no homes yet.')).toBeInTheDocument();
  });
});

it('renders the validated sample scene on the demo page', async () => {
  renderApp('/demo');
  expect(await screen.findByRole('img', { name: /3D view of a sample home/ })).toBeInTheDocument();
});

it('shows an error with the correlation id when the API fails', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve(
        json(
          { title: 'Internal Server Error', status: 500, correlationId: 'cid-9' },
          500,
          'application/problem+json',
        ),
      ),
    ),
  );
  render(
    <App
      queryClient={
        new (await import('@tanstack/react-query')).QueryClient({
          defaultOptions: { queries: { retry: false } },
        })
      }
      initialPath="/"
    />,
  );
  expect(await screen.findByRole('alert')).toHaveTextContent('Reference: cid-9');
});

it('renders a not-found page', async () => {
  renderApp('/nope');
  expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
});
