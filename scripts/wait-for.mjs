// Polls a URL until it returns HTTP 200 or the timeout (seconds) expires. Usage: wait-for.mjs URL [SECONDS]
const [url, seconds = '180'] = process.argv.slice(2);
if (!url) {
  console.error('usage: wait-for.mjs URL [SECONDS]');
  process.exit(2);
}
const deadline = Date.now() + Number(seconds) * 1000;
let last = '';
let ready = false;
while (!ready && Date.now() < deadline) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (res.status === 200) {
      ready = true;
      break;
    }
    last = `HTTP ${res.status}`;
  } catch (err) {
    last = err instanceof Error ? err.message : String(err);
  }
  await new Promise((r) => setTimeout(r, 2000));
}
// Set exitCode instead of calling process.exit() so pending sockets close cleanly.
if (ready) {
  console.log(`ready: ${url}`);
} else {
  console.error(`timeout waiting for ${url} (last: ${last})`);
  process.exitCode = 1;
}
