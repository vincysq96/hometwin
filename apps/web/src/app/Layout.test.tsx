import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useMemo } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useRegisterCommands } from '../features/design/commands';
import { Layout } from './Layout';

function PageWithCommands({ onRun }: { onRun: () => void }) {
  const commands = useMemo(
    () => [{ id: 'page', group: 'Page', label: 'Do the page thing', run: onRun }],
    [onRun],
  );
  useRegisterCommands('page', commands);
  return <p>page</p>;
}

function renderShell(onRun = vi.fn()) {
  const router = createMemoryRouter([
    {
      path: '/',
      element: <Layout navigate={vi.fn()} />,
      children: [{ index: true, element: <PageWithCommands onRun={onRun} /> }],
    },
  ]);
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return onRun;
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify({ authenticated: false }), {
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    ),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('app shell (M7)', () => {
  it('switches the theme and remembers it', async () => {
    renderShell();
    const glass = await screen.findByRole('radio', { name: 'Glass (dark)' });
    await userEvent.click(glass);
    expect(document.documentElement.dataset.theme).toBe('glass');
    expect(localStorage.getItem('hometwin.theme')).toBe('glass');
    expect(glass).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(screen.getByRole('radio', { name: 'System' }));
    expect(localStorage.getItem('hometwin.theme')).toBeNull();
  });

  it('opens the palette with Ctrl+K and runs a command the page registered', async () => {
    const onRun = renderShell();
    await screen.findByText('page');
    await userEvent.keyboard('{Control>}k{/Control}');
    const input = await screen.findByRole('combobox', { name: /Search actions/ });
    await userEvent.type(input, 'page thing');
    expect(screen.getAllByRole('option')).toHaveLength(1);
    await userEvent.keyboard('{Enter}');
    expect(onRun).toHaveBeenCalledOnce();
    await waitFor(() => {
      expect(screen.queryByRole('combobox', { name: /Search actions/ })).toBeNull();
    });
  });

  it('offers navigation and theme commands from the top-bar button', async () => {
    renderShell();
    await userEvent.click(await screen.findByRole('button', { name: /Commands/ }));
    await userEvent.type(await screen.findByRole('combobox'), 'theme glass');
    await userEvent.keyboard('{Enter}');
    expect(document.documentElement.dataset.theme).toBe('glass');
  });
});
