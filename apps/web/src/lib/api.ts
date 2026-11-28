import { client } from '@hometwin/api-client';

/** Thrown for any non-2xx API response; carries the RFC 9457 problem document when present. */
export class ApiError extends Error {
  readonly status: number;
  readonly problemType: string | undefined;
  readonly correlationId: string | undefined;

  constructor(status: number, problem: unknown) {
    const p = (typeof problem === 'object' && problem !== null ? problem : {}) as Record<
      string,
      unknown
    >;
    super(typeof p['detail'] === 'string' ? p['detail'] : `HTTP ${status}`);
    this.name = 'ApiError';
    this.status = status;
    this.problemType = typeof p['type'] === 'string' ? p['type'] : undefined;
    this.correlationId = typeof p['correlationId'] === 'string' ? p['correlationId'] : undefined;
  }
}

let csrfToken: string | null = null;

/** Set from the session endpoint; sent on every state-changing request. */
export function setCsrfToken(token: string | null): void {
  csrfToken = token;
}

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

export function configureApiClient(): void {
  // Same-origin: the web app and the API are served behind one origin (proxy), cookies flow.
  client.setConfig({ baseUrl: window.location.origin, credentials: 'same-origin' });
  client.interceptors.request.use((request) => {
    if (!SAFE.has(request.method) && csrfToken) {
      request.headers.set('X-CSRF-Token', csrfToken);
    }
    return request;
  });
}

/** Unwraps a generated-SDK result, throwing ApiError on failure. */
export function unwrap<T>(result: { data?: T; error?: unknown; response?: Response }): T {
  if (result.error !== undefined || result.data === undefined) {
    throw new ApiError(result.response?.status ?? 0, result.error);
  }
  return result.data;
}
