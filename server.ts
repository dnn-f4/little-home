import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import compression from 'compression';
import dotenv from 'dotenv';
import { WebSocketServer, type WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import { RoomManager, type RoomState } from './server/rooms';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const rooms = new RoomManager();

  // Disable Nagle's algorithm for lowest real-time multiplayer latency
  server.on('connection', (socket) => {
    socket.setNoDelay(true);
  });

  // Gzip text assets (huge win for 27MB export.obj ASCII file -> ~4MB over the wire!)
  app.use(
    compression({
      threshold: 1024,
      filter: (req, res) => {
        if (req.path.endsWith('.obj') || req.path.endsWith('.mtl')) return true;
        return compression.filter(req, res);
      },
    }),
  );

  // Explicit MIME & caching hints for 3D assets
  const setAssetHeaders = (res: express.Response, filePath: string) => {
    if (filePath.endsWith('.vrm')) {
      res.setHeader('Content-Type', 'model/gltf-binary');
      res.setHeader('Cache-Control', 'public, max-age=86400');
    } else if (filePath.endsWith('.fbx') || filePath.endsWith('.obj') || filePath.endsWith('.mtl')) {
      res.setHeader('Cache-Control', 'public, max-age=86400');
    }
  };

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.roomCount });
  });

  // YouTube Data API is intentionally disabled so no API key or billing is required.
  // Direct YouTube links work directly via the embedded YouTube IFrame Player.
  const handleYouTubeLinkOnly: express.RequestHandler = (_req, res) => {
    res.json({
      error: 'Fitur cari judul dinonaktifkan sementara. Tempel langsung link YouTube (watch, youtu.be, atau shorts).',
    });
  };

  app.get('/api/yt', handleYouTubeLinkOnly);
  app.get('/yt', handleYouTubeLinkOnly);

  // Low-latency WebSocket server on the exact same port 3000
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    perMessageDeflate: false, // zero CPU zlib overhead on tiny real-time pose packets
    maxPayload: 256 * 1024,
  });

  // Periodic sweep of expired empty rooms & stale sockets
  const sweepTimer = setInterval(() => {
    rooms.sweepExpired();
    wss.clients.forEach((client) => {
      const c = client as WebSocket & { isAlive?: boolean };
      if (c.isAlive === false) {
        c.terminate();
        return;
      }
      c.isAlive = false;
      c.ping();
    });
  }, 30_000);
  sweepTimer.unref?.();

  wss.on('connection', (ws) => {
    const sock = ws as WebSocket & { isAlive?: boolean };
    sock.isAlive = true;
    sock.on('pong', () => {
      sock.isAlive = true;
    });

    let activeRoom: RoomState | null = null;
    let playerId: 0 | 1 | null = null;

    const safeSend = (msg: Record<string, unknown>) => {
      if (ws.readyState === ws.OPEN) {
        ws.send(JSON.stringify(msg));
      }
    };

    ws.on('message', (data) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return;
      }
      if (!msg || typeof msg.t !== 'string') return;

      if (msg.t === 'join') {
        if (activeRoom && playerId !== null) {
          rooms.leave(activeRoom, playerId);
          activeRoom = null;
          playerId = null;
        }
        const res = rooms.join(
          String(msg.code || ''),
          String(msg.map || 'Modern'),
          safeSend,
          String(msg.nick || ''),
          msg.gender === 'male' ? 'male' : 'female',
        );
        if (!res.ok) {
          safeSend({ t: 'full', error: res.error });
          return;
        }
        activeRoom = res.room;
        playerId = res.id;
        return;
      }

      if (msg.t === 'ping') {
        safeSend({ t: 'pong', ts: Number(msg.ts) || 0, st: Date.now() });
        return;
      }

      if (activeRoom && playerId !== null) {
        rooms.handleMessage(activeRoom, playerId, msg);
      }
    });

    const onDisconnect = () => {
      if (activeRoom && playerId !== null) {
        rooms.leave(activeRoom, playerId);
        activeRoom = null;
        playerId = null;
      }
    };

    ws.on('close', onDisconnect);
    ws.on('error', onDisconnect);
  });

  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { setHeaders: setAssetHeaders }));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    app.use(express.static(path.resolve(__dirname, 'public'), { setHeaders: setAssetHeaders }));
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: process.env.DISABLE_HMR !== 'true' },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Rumah Kita server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
