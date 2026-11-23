import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

// The built page may only talk to its own origin, plus devnet RPC and a wallet on this phone when the owner connects one.
// Dev mode can't use this, because hot reloading needs inline scripts.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  // The build inlines its smallest font files as data: URLs.
  "font-src 'self' data:",
  // Solana devnet RPC, for the phone wallet's transactions, and Mobile Wallet Adapter, which talks to the wallet app on
  // the same phone over a local websocket.
  "connect-src 'self' https://api.devnet.solana.com ws://localhost:* ws://127.0.0.1:*",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

function contentSecurityPolicy(): Plugin {
  return {
    name: "wardy-agent-csp",
    apply: "build",
    transformIndexHtml: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: CONTENT_SECURITY_POLICY }, injectTo: "head-prepend" }],
  };
}

export default defineConfig({
  plugins: [react(), contentSecurityPolicy()],
  build: { sourcemap: false },
  // The wallet libraries were written for Node too, and look for its `global`. In a browser that's `globalThis`. The
  // generated Solana client reads process.env.NODE_ENV, which only exists in Node: give it the build's mode instead.
  define: { global: "globalThis", "process.env.NODE_ENV": JSON.stringify(process.env.NODE_ENV ?? "development") },
});
