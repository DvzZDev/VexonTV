# HTTP Stream Relay (Basic Guide)

> This document is a short, basic overview and will evolve as relay support matures.

## Why a Relay?

Samsung Tizen's AVPlay player does not honor system HTTP proxy settings and cannot be
pointed at a `host:port` forward proxy. Streams, playlists, Xtream API calls and EPG
requests therefore need a regular HTTP(S) endpoint that fetches upstream resources on the
TV's behalf. VexonTV calls this endpoint a **stream relay** and configures it with a
`Proxy URL`.

A relay is optional. Without one, VexonTV connects to sources directly.

## Supported Proxy URL Formats

Two formats are accepted:

1. **Base URL**: the requested URL is appended as an encoded `url` query parameter.

   ```text
   https://relay.example.com/proxy
   https://relay.example.com/proxy?token=secret
   ```

   Example request: `https://relay.example.com/proxy?token=secret&url=https%3A%2F%2Fupstream%2F...`

2. **`{url}` template**: `{url}` is replaced with the URL-encoded target URL. Existing
   query parameters and path prefixes are preserved, so templates such as MediaFlow
   Proxy or custom token URLs work as-is.

   ```text
   https://mediaflow.example.com/proxy/{url}
   https://relay.example.com/stream?token=secret&url={url}
   ```

   `{url}` must appear in the URL; the rest of the template must be a valid
   `http://` or `https://` URL.

### Precedence

A per-source `proxyUrl` overrides the global default configured in Settings. When the
target is already proxied (same relay origin/path, or a template match), VexonTV avoids
proxying it a second time.

## Minimal Relay Contract

- **`raw=1` passthrough**: When `raw=1` is set, return the upstream response body
  unchanged (playlists, Xtream API JSON, EPG XML). Required for login/API calls and M3U
  loads that need untouched bytes.
- **Streaming `.ts` passthrough**: Stream segments without buffering the whole body,
  forward `Range` requests and return `Cache-Control: no-store`.
- **HLS `.m3u8` rewriting**: Rewrite URI lines and `URI="..."` attributes to route
  through the relay, preserving the relay's auth token/query parameters. Relative
  segment URLs must resolve against the upstream playlist URL.
- **CORS**: Response must include `Access-Control-Allow-Origin: *` (or the TV origin) and
  allow `Range, Content-Type, Accept, Authorization`. Handle `OPTIONS` preflight.
- **Compression**: If upstream sends gzip and the relay decodes it, strip the upstream
  `content-length` header so the body length stays correct.

## Security Notes

- Always use `https://` relay URLs so credentials and stream URLs are not sent in clear
  text.
- Require an auth token in the query string or path: AVPlay cannot send arbitrary
  `Authorization` headers for stream and playlist requests.
- Block private, loopback, link-local and cloud metadata IP targets (for example
  `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.169.254`,
  `::1`, `fc00::/7`) to prevent SSRF, including after DNS resolution and redirects.
- Source credentials and stream URLs transit the relay. Only use a relay you trust and
  self-host where possible.
