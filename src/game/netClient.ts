// Low-latency real-time WebSocket multiplayer client with auto-reconnect & RTT measurement
import { smoothRtt } from './logic';
import type { Gender, NetMessage } from './types';

export interface NetClient {
  send: (msg: NetMessage) => void;
  close: () => void;
  isConnected: () => boolean;
}

export function connectMultiplayer(opts: {
  code: string;
  map: string;
  nick: string;
  gender: Gender;
  onMessage: (msg: NetMessage) => void;
  onConnectionChange: (info: { connected: boolean; reconnecting: boolean; rttMs: number | null }) => void;
  onError: (text: string) => void;
}): NetClient {
  const { code, map, nick, gender, onMessage, onConnectionChange, onError } = opts;
  let ws: WebSocket | null = null;
  let closedByUser = false;
  let retryAttempt = 0;
  let retryTimer: number | undefined;
  let pingTimer: number | undefined;
  let rttMs: number | null = null;
  let everOpened = false;

  const wsUrl = () => {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  };

  const emitConn = (connected: boolean, reconnecting: boolean) => {
    onConnectionChange({ connected, reconnecting, rttMs });
  };

  const stopTimers = () => {
    if (retryTimer !== undefined) {
      window.clearTimeout(retryTimer);
      retryTimer = undefined;
    }
    if (pingTimer !== undefined) {
      window.clearInterval(pingTimer);
      pingTimer = undefined;
    }
  };

  const sendPing = () => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ t: 'ping', ts: performance.now() }));
    }
  };

  const connect = () => {
    if (closedByUser) return;
    const socket = new WebSocket(wsUrl());
    ws = socket;

    socket.onopen = () => {
      if (closedByUser || socket !== ws) {
        socket.close();
        return;
      }
      everOpened = true;
      retryAttempt = 0;
      socket.send(JSON.stringify({ t: 'join', code, map, nick, gender }));
      emitConn(true, false);
      sendPing();
      if (pingTimer !== undefined) window.clearInterval(pingTimer);
      pingTimer = window.setInterval(sendPing, 2500);
    };

    socket.onmessage = (event) => {
      let msg: NetMessage;
      try {
        msg = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (msg.t === 'pong') {
        const ts = Number(msg.ts) || 0;
        if (ts > 0) {
          rttMs = smoothRtt(rttMs, performance.now() - ts);
          emitConn(true, false);
        }
        return;
      }
      // Adjust TV playback clock offset against local clock
      if (msg.tv && typeof msg.tv === 'object' && typeof msg.age === 'number') {
        (msg.tv as { at: number }).at = Date.now() - msg.age;
      }
      if (msg.t === 'full') {
        const errText = String(msg.error || 'Kamar sudah berisi dua orang.');
        closedByUser = true;
        stopTimers();
        socket.close();
        onError(errText);
        return;
      }
      onMessage(msg);
    };

    socket.onclose = () => {
      if (socket !== ws) return;
      if (pingTimer !== undefined) {
        window.clearInterval(pingTimer);
        pingTimer = undefined;
      }
      if (closedByUser) {
        emitConn(false, false);
        return;
      }
      if (!everOpened && retryAttempt >= 3) {
        emitConn(false, false);
        onError('Tidak dapat terhubung ke server multiplayer. Coba lagi.');
        return;
      }
      retryAttempt += 1;
      const delay = Math.min(5000, 600 * Math.pow(1.6, retryAttempt - 1));
      emitConn(false, true);
      retryTimer = window.setTimeout(connect, delay);
    };

    socket.onerror = () => {
      // Handled gracefully by onclose reconnect flow
    };
  };

  connect();

  return {
    send(msg: NetMessage) {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(msg));
      }
    },
    isConnected() {
      return Boolean(ws && ws.readyState === WebSocket.OPEN);
    },
    close() {
      closedByUser = true;
      stopTimers();
      if (ws) {
        ws.close();
        ws = null;
      }
      emitConn(false, false);
    },
  };
}
