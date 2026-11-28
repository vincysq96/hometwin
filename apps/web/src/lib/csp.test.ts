import { getNonce } from 'get-nonce';
import { afterEach, expect, it } from 'vitest';
import { installCspNonce, readCspNonce } from './csp';

function withMeta(content: string): Document {
  const doc = document.implementation.createHTMLDocument();
  const meta = doc.createElement('meta');
  meta.name = 'csp-nonce';
  meta.content = content;
  doc.head.append(meta);
  return doc;
}

afterEach(() => {
  document.head.innerHTML = '';
});

it('reads a rendered nonce', () => {
  expect(readCspNonce(withMeta('3f1c2b8e-1d2a-4c55-9a0b-7e6f5d4c3b2a'))).toBe(
    '3f1c2b8e-1d2a-4c55-9a0b-7e6f5d4c3b2a',
  );
});

it('ignores the unrendered template placeholder and missing meta', () => {
  expect(readCspNonce(withMeta('{{placeholder "http.request.uuid"}}'))).toBeUndefined();
  expect(readCspNonce(document.implementation.createHTMLDocument())).toBeUndefined();
});

it('hands the nonce to style-injecting libraries', () => {
  installCspNonce(withMeta('abcdefghijklmnop1234'));
  expect(getNonce()).toBe('abcdefghijklmnop1234');
});
