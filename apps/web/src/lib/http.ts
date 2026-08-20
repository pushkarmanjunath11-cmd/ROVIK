/**
 * The origin a browser can actually reach, computed from a request.
 *
 * `new URL(request.url).origin` looks like the obvious way to build an absolute redirect
 * URL, but it reflects the *server's own bind address* in this project's setup, not what
 * the client connected to: `server.ts` defaults `HOST` to `0.0.0.0` (as does
 * docker-compose.yml), and Next's custom-server integration echoes that bind hostname back
 * into the request URL it hands to route handlers. A redirect built from it points at
 * `http://0.0.0.0:3000/...`, which no browser can open (`ERR_ADDRESS_INVALID`) — found by
 * actually clicking through the OAuth and billing redirect flows, not by inspection.
 *
 * The `Host` header is mandatory in HTTP/1.1 and reflects what the client actually
 * addressed, so it — or `X-Forwarded-Host` behind a proxy — is what this builds from
 * instead. `request.url`'s origin is a last resort for the rare case neither is present.
 */
export function requestOrigin(request: Request): string {
  const headerOrigin = request.headers.get("origin");
  if (headerOrigin) return headerOrigin;

  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (host) {
    const proto =
      request.headers.get("x-forwarded-proto") ??
      (process.env.NODE_ENV === "production" ? "https" : "http");
    return `${proto}://${host}`;
  }

  return new URL(request.url).origin;
}
