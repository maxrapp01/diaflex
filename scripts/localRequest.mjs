// Vite plugins run before Vite's own host check. The CLI has no Origin header.
export function isLocalRequest(req) {
  const { host, origin } = req.headers;
  const peer = req.socket.remoteAddress;
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(peer)) return false;
  if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host)) return false;
  return !origin || origin === `${req.socket.encrypted ? 'https' : 'http'}://${host}`;
}
