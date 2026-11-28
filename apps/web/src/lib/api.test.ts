import { describe, expect, it } from 'vitest';
import { ApiError, unwrap } from './api';

describe('ApiError', () => {
  it('reads RFC 9457 fields', () => {
    const err = new ApiError(412, {
      type: 'urn:hometwin:problem:version-conflict',
      detail: 'Home was modified',
      correlationId: 'abc',
    });
    expect(err.status).toBe(412);
    expect(err.message).toBe('Home was modified');
    expect(err.problemType).toBe('urn:hometwin:problem:version-conflict');
    expect(err.correlationId).toBe('abc');
  });

  it('tolerates non-problem bodies', () => {
    const err = new ApiError(502, 'Bad gateway');
    expect(err.message).toBe('HTTP 502');
    expect(err.problemType).toBeUndefined();
  });
});

describe('unwrap', () => {
  it('returns data', () => {
    expect(unwrap({ data: 1 })).toBe(1);
  });

  it('throws ApiError with the response status', () => {
    const response = new Response(null, { status: 404 });
    expect(() => unwrap({ error: { title: 'Not Found' }, response })).toThrow(ApiError);
  });
});
