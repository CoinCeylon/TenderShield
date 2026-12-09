// Security headers for the TenderShield web build (applied by `vite preview`; hosting must send
// the same set). No wildcards and no 'unsafe-inline' / 'unsafe-eval'.
//   script-src 'wasm-unsafe-eval': required to compile the Midnight ledger, on-chain runtime and
//     generated-contract WebAssembly (WebAssembly.instantiate/compile). It permits WASM
//     compilation only, not JavaScript eval.
//   connect-src: same origin (public API, /proof-server proxy, /zk artifacts) plus the exact
//     Midnight Preview indexer and RPC hosts used for independent verification.
// The Vite dev server injects inline React refresh scripts, so the CSP is enforced on the built
// app (preview/hosting) and only the non-CSP headers are sent in development.
export const PREVIEW_CONNECT_HOSTS = ['https://indexer.preview.midnight.network', 'https://rpc.preview.midnight.network'] as const

export const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  `connect-src 'self' ${PREVIEW_CONNECT_HOSTS.join(' ')}`,
  "worker-src 'self'",
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
].join('; ')

export const BASE_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=()',
}

export const PREVIEW_HEADERS: Record<string, string> = { ...BASE_HEADERS, 'Content-Security-Policy': CONTENT_SECURITY_POLICY }
