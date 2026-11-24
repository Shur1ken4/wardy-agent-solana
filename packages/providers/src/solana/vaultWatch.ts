// Tells Wardy Agent the moment the vault's token account changes on Solana, instead of waiting for the next look.
// One JSON-RPC websocket subscription (accountSubscribe, "confirmed"). It only says "something changed": what changed is
// read the usual way, so a dropped or fake notification can never raise an alert on its own. Reconnects by itself.
export interface VaultWatch {
  stop(): void;
}

export function watchAccount(options: {
  wsUrl: string;
  account: string;
  onChange: () => void;
  /** A burst of changes (a payment and its fee) is one look. */
  debounceMs?: number;
  /** For tests. */
  WebSocketImpl?: typeof WebSocket;
}): VaultWatch {
  const Socket = options.WebSocketImpl ?? globalThis.WebSocket;
  let stopped = false;
  let socket: WebSocket | null = null;
  let retry = 1_000;
  let debounce: ReturnType<typeof setTimeout> | undefined;
  let reconnect: ReturnType<typeof setTimeout> | undefined;
  let ping: ReturnType<typeof setInterval> | undefined;

  const changed = () => {
    clearTimeout(debounce);
    debounce = setTimeout(() => {
      if (!stopped) options.onChange();
    }, options.debounceMs ?? 500);
  };

  const connect = () => {
    if (stopped || !Socket) return;
    try {
      socket = new Socket(options.wsUrl);
    } catch {
      scheduleReconnect();
      return;
    }
    socket.addEventListener("open", () => {
      retry = 1_000;
      socket?.send(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "accountSubscribe", params: [options.account, { encoding: "base64", commitment: "confirmed" }] }));
      // Public RPCs drop quiet sockets; a cheap request keeps it open.
      clearInterval(ping);
      ping = setInterval(() => socket?.send(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "getHealth" })), 30_000);
    });
    socket.addEventListener("message", (event) => {
      try {
        const message = JSON.parse(String(event.data)) as { method?: string };
        if (message.method === "accountNotification") changed();
      } catch {
        // Not ours to understand; the next look reads the chain anyway.
      }
    });
    socket.addEventListener("close", () => {
      clearInterval(ping);
      scheduleReconnect();
    });
    socket.addEventListener("error", () => socket?.close());
  };

  const scheduleReconnect = () => {
    if (stopped) return;
    clearTimeout(reconnect);
    reconnect = setTimeout(connect, retry);
    retry = Math.min(retry * 2, 30_000);
    // Anything that moved while the socket was down is caught by the look after reconnecting.
    changed();
  };

  connect();
  return {
    stop() {
      stopped = true;
      clearTimeout(debounce);
      clearTimeout(reconnect);
      clearInterval(ping);
      socket?.close();
    },
  };
}
