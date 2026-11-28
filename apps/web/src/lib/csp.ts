import { setNonce } from 'get-nonce';

/**
 * The production server (Caddy) renders a fresh CSP nonce into <meta name="csp-nonce"> on every
 * request and allows it in `style-src`. Libraries that must inject <style> tags at runtime
 * (Radix's scroll lock via react-style-singleton) read it through get-nonce. In development the
 * template is not rendered and no CSP is sent, so the placeholder is ignored.
 */
export function readCspNonce(doc: Document = document): string | undefined {
  const value = doc.querySelector<HTMLMetaElement>('meta[name="csp-nonce"]')?.content ?? '';
  return /^[A-Za-z0-9+/=_-]{16,}$/.test(value) ? value : undefined;
}

export function installCspNonce(doc: Document = document): void {
  const nonce = readCspNonce(doc);
  if (nonce) setNonce(nonce);
}
