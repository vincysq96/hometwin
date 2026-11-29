import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { configureApiClient } from '../../lib/api';
import { AccountData, EXPORT_URL } from './AccountData';

const requests: { method: string; url: string; body: string }[] = [];
let status = 204;

beforeAll(() => {
  configureApiClient();
});
afterEach(() => {
  requests.length = 0;
  status = 204;
  vi.unstubAllGlobals();
});

function setup() {
  vi.stubGlobal('fetch', async (input: Request) => {
    requests.push({ method: input.method, url: input.url, body: await input.text() });
    return status === 204
      ? new Response(null, { status })
      : new Response(JSON.stringify({ title: 'Boom', status }), {
          status,
          headers: { 'Content-Type': 'application/problem+json' },
        });
  });
  const onDeleted = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AccountData onDeleted={onDeleted} />
    </QueryClientProvider>,
  );
  return onDeleted;
}

describe('AccountData', () => {
  it('offers the export as a download link', () => {
    setup();
    const link = screen.getByRole('link', { name: 'Download my data' });
    expect(link).toHaveAttribute('href', EXPORT_URL);
    expect(link).toHaveAttribute('download');
  });

  it('deletes the account only after the confirmation word is typed', async () => {
    const onDeleted = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Delete my account' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete your account?' });
    expect(dialog).toHaveTextContent('cannot be undone');
    const go = screen.getByRole('button', { name: 'Delete everything' });
    expect(go).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Type "delete" to confirm'), 'del');
    expect(go).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Type "delete" to confirm'), 'ete');
    await userEvent.click(go);
    expect(onDeleted).toHaveBeenCalledTimes(1);
    expect(requests).toEqual([
      {
        method: 'DELETE',
        url: 'http://localhost:3000/api/v1/account',
        body: JSON.stringify({ confirm: 'delete my account' }),
      },
    ]);
  });

  it('reports a failure and keeps the dialog open', async () => {
    status = 500;
    const onDeleted = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Delete my account' }));
    await userEvent.type(screen.getByLabelText('Type "delete" to confirm'), 'DELETE');
    await userEvent.click(screen.getByRole('button', { name: 'Delete everything' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be deleted');
    expect(onDeleted).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Delete everything' })).toBeEnabled();
  });
});
