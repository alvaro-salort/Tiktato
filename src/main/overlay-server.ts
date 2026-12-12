import crypto from 'node:crypto';
import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import path from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import type {
  GiftCatalogItem,
  OverlayRuntimeConfig,
  OverlayWsMessage,
  PublicJar
} from '../shared/types';
import { AUDIO_MIME_TYPES, clampNumber } from '../shared/utils';
import type { AppLogger } from './logger';

const MIME: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  ...AUDIO_MIME_TYPES
};

const OVERLAY_CSP =
  "default-src 'self' https: data:; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' http://127.0.0.1:* http://localhost:* https: data: blob:; media-src 'self' http://127.0.0.1:* http://localhost:* https: data: blob:; connect-src 'self' http://127.0.0.1:* http://localhost:* ws://127.0.0.1:* ws://localhost:*; object-src 'none';";

interface OverlayClientSocket extends WebSocket {
  isAlive?: boolean;
  clientType?: 'overlay' | 'jar';
}

export function tokenMatches(expected: unknown, received: unknown): boolean {
  const left = Buffer.from(String(expected || ''));
  const right = Buffer.from(String(received || ''));
  return left.length === right.length && left.length > 0 && crypto.timingSafeEqual(left, right);
}

export function resolveCorsOrigin(
  request: Pick<IncomingMessage, 'headers'> | null | undefined,
  port = 3477
): string {
  const activePort = Number(port) || 3477;
  const defaultOrigin = `http://127.0.0.1:${activePort}`;
  const rawOrigin = String(request?.headers?.origin || '').trim().replace(/\/+$/, '');
  if (!rawOrigin) return defaultOrigin;
  if (
    rawOrigin.toLowerCase() === `http://127.0.0.1:${activePort}` ||
    rawOrigin.toLowerCase() === `http://localhost:${activePort}`
  ) {
    return rawOrigin;
  }
  return defaultOrigin;
}

function sendJson(
  response: ServerResponse,
  status: number,
  payload: unknown,
  { origin }: { origin?: string } = {}
): void {
  const body = JSON.stringify(payload);
  const headers: Record<string, string | number> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    Vary: 'Origin'
  };
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  response.writeHead(status, headers);
  response.end(body);
}

function serveFile(
  request: IncomingMessage,
  response: ServerResponse,
  filePath: string,
  {
    cache = false,
    cacheVisibility = 'public',
    port = 3477
  }: { cache?: boolean; cacheVisibility?: 'public' | 'private'; port?: number } = {}
): void {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(filePath);
    if (!stat.isFile()) {
      sendJson(
        response,
        404,
        { error: 'No encontrado' },
        { origin: resolveCorsOrigin(request, port) }
      );
      return;
    }
  } catch {
    sendJson(
      response,
      404,
      { error: 'No encontrado' },
      { origin: resolveCorsOrigin(request, port) }
    );
    return;
  }

  const extension = path.extname(filePath).toLowerCase();
  const contentType = MIME[extension] || 'application/octet-stream';
  const total = stat.size;
  const rangeHeader = request.headers?.range;
  const allowedOrigin = resolveCorsOrigin(request, port);
  const cacheControl = cache
    ? `${cacheVisibility === 'private' ? 'private' : 'public'}, max-age=3600`
    : 'no-store';

  const baseHeaders: Record<string, string | number> = {
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Range, Content-Type, Authorization',
    Vary: 'Origin',
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff'
  };

  if (request.method === 'OPTIONS') {
    response.writeHead(204, baseHeaders);
    response.end();
    return;
  }

  if (request.method === 'HEAD') {
    response.writeHead(200, {
      ...baseHeaders,
      'Content-Length': total
    });
    response.end();
    return;
  }

  const attachStreamHandlers = (stream: fs.ReadStream): void => {
    response.on('close', () => stream.destroy());
    stream.on('error', (error: NodeJS.ErrnoException) => {
      if (!response.headersSent) {
        const status = error?.code === 'ENOENT' ? 404 : 500;
        sendJson(
          response,
          status,
          { error: status === 404 ? 'No encontrado' : 'Error interno al leer el archivo' },
          { origin: allowedOrigin }
        );
      } else {
        response.destroy(error);
      }
    });
  };

  if (typeof rangeHeader === 'string' && rangeHeader.startsWith('bytes=')) {
    const rangeSpec = rangeHeader.slice(6).trim();
    if (!/^\d*-\d*$/.test(rangeSpec) || rangeSpec === '-') {
      response.writeHead(416, {
        ...baseHeaders,
        'Content-Range': `bytes */${total}`
      });
      response.end();
      return;
    }

    const [rawStart, rawEnd] = rangeSpec.split('-');
    let start: number;
    let end: number;

    if (rawStart === '') {
      const suffixLength = Number(rawEnd);
      if (!Number.isFinite(suffixLength) || suffixLength <= 0) {
        response.writeHead(416, {
          ...baseHeaders,
          'Content-Range': `bytes */${total}`
        });
        response.end();
        return;
      }
      start = Math.max(0, total - suffixLength);
      end = total - 1;
    } else {
      start = Number(rawStart);
      end = rawEnd === '' ? total - 1 : Number(rawEnd);
    }

    if (
      Number.isNaN(start) ||
      Number.isNaN(end) ||
      start < 0 ||
      start >= total ||
      start > end
    ) {
      response.writeHead(416, {
        ...baseHeaders,
        'Content-Range': `bytes */${total}`
      });
      response.end();
      return;
    }

    if (end >= total) {
      end = total - 1;
    }

    const chunkSize = end - start + 1;
    response.writeHead(206, {
      ...baseHeaders,
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Content-Length': chunkSize
    });
    const stream = fs.createReadStream(filePath, { start, end });
    attachStreamHandlers(stream);
    stream.pipe(response);
    return;
  }

  response.writeHead(200, {
    ...baseHeaders,
    'Content-Length': total
  });
  const stream = fs.createReadStream(filePath);
  attachStreamHandlers(stream);
  stream.pipe(response);
}

function safeChild(root: string, requested: string): string | null {
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(resolvedRoot, path.basename(requested));
  const rootPrefix = resolvedRoot.endsWith(path.sep) ? resolvedRoot : `${resolvedRoot}${path.sep}`;
  if (process.platform === 'win32') {
    return resolved.toLowerCase().startsWith(rootPrefix.toLowerCase()) ? resolved : null;
  }
  return resolved.startsWith(rootPrefix) ? resolved : null;
}

export interface OverlayServerOptions {
  overlayDir: string;
  sharedDir: string;
  soundsDir: string;
  token: string;
  port?: number;
  logger?: Pick<AppLogger, 'info' | 'warn' | 'error'> | Console;
}

export class OverlayServer {
  readonly overlayDir: string;
  readonly sharedDir: string;
  readonly soundsDir: string;
  readonly token: string;
  readonly requestedPort: number;
  readonly logger: Pick<AppLogger, 'info' | 'warn' | 'error'> | Console;

  server: http.Server | null = null;
  wss: WebSocketServer | null = null;
  port: number | null = null;
  clients = new Set<OverlayClientSocket>();
  config: Partial<OverlayRuntimeConfig> = {};
  jar: Partial<PublicJar> = {};
  gifts: GiftCatalogItem[] = [];
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  constructor({
    overlayDir,
    sharedDir,
    soundsDir,
    token,
    port = 3477,
    logger = console
  }: OverlayServerOptions) {
    this.overlayDir = overlayDir;
    this.sharedDir = sharedDir;
    this.soundsDir = soundsDir;
    this.token = token;
    const requested = Number(port);
    this.requestedPort = Number.isFinite(requested) ? requested : 3477;
    this.logger = logger;
  }

  async start(): Promise<number> {
    if (this.server && this.port !== null) return this.port;
    this.wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
    this.wss.on('connection', (socket: OverlayClientSocket, request: IncomingMessage) => {
      socket.isAlive = true;
      let clientType: 'overlay' | 'jar' = 'overlay';
      try {
        const reqUrl = new URL(request?.url || '/', `http://127.0.0.1:${this.port || 3477}`);
        if (reqUrl.searchParams.get('client') === 'jar') clientType = 'jar';
      } catch {
        // Ignorado.
      }
      socket.clientType = clientType;
      this.clients.add(socket);
      this.send(socket, {
        type: 'hello',
        config: this.config as OverlayRuntimeConfig,
        jar: this.jar as PublicJar,
        gifts: this.gifts
      });
      socket.on('pong', () => {
        socket.isAlive = true;
      });
      socket.on('close', () => this.clients.delete(socket));
      socket.on('error', () => this.clients.delete(socket));
    });

    this.server = http.createServer((request, response) => this.handleHttp(request, response));
    this.server.on('upgrade', (request, socket, head) =>
      this.handleUpgrade(request, socket as Socket, head)
    );

    const ports =
      this.requestedPort === 0
        ? [0]
        : Array.from({ length: 20 }, (_, index) => this.requestedPort + index);

    let lastError: unknown = null;
    for (const candidate of ports) {
      try {
        this.port = await this.listen(candidate);
        this.server.on('error', (error) => {
          this.logger.error?.('[overlay] error del servidor', error);
        });
        this.startHeartbeat();
        this.logger.info?.(`[overlay] servidor escuchando en http://127.0.0.1:${this.port}`);
        return this.port;
      } catch (error) {
        lastError = error;
        if ((error as NodeJS.ErrnoException)?.code !== 'EADDRINUSE') break;
      }
    }

    if (this.wss) {
      try {
        this.wss.close();
      } catch {
        // Ignorado.
      }
      this.wss = null;
    }
    this.closeServerRef();
    throw lastError instanceof Error
      ? lastError
      : new Error('No se pudo iniciar el servidor del overlay.');
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      for (const client of this.clients) {
        if (client.isAlive === false) {
          this.clients.delete(client);
          try {
            client.terminate();
          } catch {
            // Ignorado.
          }
          continue;
        }
        client.isAlive = false;
        try {
          client.ping();
        } catch {
          // Ignorado.
        }
      }
    }, 30_000);
    this.heartbeatTimer.unref?.();
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private listen(port: number): Promise<number> {
    return new Promise((resolve, reject) => {
      const server = this.server;
      if (!server) {
        reject(new Error('Servidor no inicializado.'));
        return;
      }
      const onError = (error: Error): void => {
        server.off('listening', onListening);
        reject(error);
      };
      const onListening = (): void => {
        server.off('error', onError);
        const addr = server.address() as AddressInfo | null;
        resolve(addr ? addr.port : port);
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, '127.0.0.1');
    });
  }

  private handleHttp(request: IncomingMessage, response: ServerResponse): void {
    const activePort = this.port || this.requestedPort || 3477;
    const allowedOrigin = resolveCorsOrigin(request, activePort);
    let url: URL;
    try {
      url = new URL(request.url || '/', `http://127.0.0.1:${activePort}`);
    } catch {
      sendJson(response, 400, { error: 'URL inválida' }, { origin: allowedOrigin });
      return;
    }

    let pathname = '/';
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      sendJson(response, 400, { error: 'Ruta inválida' }, { origin: allowedOrigin });
      return;
    }

    if (pathname === '/health') {
      sendJson(
        response,
        200,
        { ok: true, service: 'tiktato-overlay', clients: this.clients.size },
        { origin: allowedOrigin }
      );
      return;
    }

    if (pathname === '/' || pathname === '/overlay' || pathname === '/overlay/') {
      response.setHeader('Content-Security-Policy', OVERLAY_CSP);
      serveFile(request, response, path.join(this.overlayDir, 'index.html'), { port: activePort });
      return;
    }

    if (pathname === '/overlay.js') {
      serveFile(request, response, path.join(this.overlayDir, 'overlay.js'), { port: activePort });
      return;
    }

    if (pathname === '/overlay.css') {
      serveFile(request, response, path.join(this.overlayDir, 'overlay.css'), { port: activePort });
      return;
    }

    if (
      pathname === '/jar' ||
      pathname === '/jar/' ||
      pathname === '/jar/test' ||
      pathname === '/jar/test/' ||
      pathname === '/jar-test'
    ) {
      response.setHeader('Content-Security-Policy', OVERLAY_CSP);
      serveFile(request, response, path.join(this.overlayDir, 'jar.html'), { port: activePort });
      return;
    }

    if (pathname === '/jar.js') {
      serveFile(request, response, path.join(this.overlayDir, 'jar.js'), { port: activePort });
      return;
    }

    if (pathname === '/jar.css') {
      serveFile(request, response, path.join(this.overlayDir, 'jar.css'), { port: activePort });
      return;
    }

    if (pathname === '/matter.min.js' || pathname === '/matter.js') {
      serveFile(request, response, path.join(this.overlayDir, 'matter.min.js'), {
        port: activePort
      });
      return;
    }

    if (pathname.startsWith('/assets/')) {
      const assetFile = safeChild(
        path.join(this.overlayDir, 'assets'),
        pathname.slice('/assets/'.length)
      );
      if (assetFile) {
        serveFile(request, response, assetFile, { cache: true, port: activePort });
        return;
      }
    }

    if (pathname === '/shared/audio-engine.js' || pathname === '/shared/utils.js') {
      const sharedFile = safeChild(this.sharedDir, pathname.slice('/shared/'.length));
      if (sharedFile) {
        serveFile(request, response, sharedFile, { port: activePort });
        return;
      }
    }

    if (pathname === '/api/config') {
      if (!tokenMatches(this.token, url.searchParams.get('token'))) {
        sendJson(response, 401, { error: 'Token inválido' }, { origin: allowedOrigin });
        return;
      }
      sendJson(response, 200, this.config, { origin: allowedOrigin });
      return;
    }

    if (pathname === '/api/jar') {
      if (!tokenMatches(this.token, url.searchParams.get('token'))) {
        sendJson(response, 401, { error: 'Token inválido' }, { origin: allowedOrigin });
        return;
      }
      sendJson(response, 200, this.jar, { origin: allowedOrigin });
      return;
    }

    if (pathname === '/api/gifts') {
      if (!tokenMatches(this.token, url.searchParams.get('token'))) {
        sendJson(response, 401, { error: 'Token inválido' }, { origin: allowedOrigin });
        return;
      }
      sendJson(response, 200, { gifts: this.gifts }, { origin: allowedOrigin });
      return;
    }

    if (pathname.startsWith('/sounds/')) {
      if (!tokenMatches(this.token, url.searchParams.get('token'))) {
        sendJson(response, 401, { error: 'Token inválido' }, { origin: allowedOrigin });
        return;
      }
      const rawFilename = pathname.slice('/sounds/'.length);
      const file = safeChild(this.soundsDir, rawFilename);
      if (!file) {
        sendJson(response, 400, { error: 'Ruta inválida' }, { origin: allowedOrigin });
        return;
      }
      serveFile(request, response, file, {
        cache: true,
        cacheVisibility: 'private',
        port: activePort
      });
      return;
    }

    if (pathname === '/favicon.ico') {
      response.writeHead(204);
      response.end();
      return;
    }

    sendJson(response, 404, { error: 'No encontrado' }, { origin: allowedOrigin });
  }

  private handleUpgrade(request: IncomingMessage, socket: Socket, head: Buffer): void {
    let url: URL;
    try {
      url = new URL(request.url || '/', `http://127.0.0.1:${this.port || 3477}`);
    } catch {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }
    if (url.pathname !== '/ws' || !tokenMatches(this.token, url.searchParams.get('token'))) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    const origin = String(request.headers.origin || '').trim().toLowerCase();
    const activePort = this.port || 3477;
    const localOrigin = `http://127.0.0.1:${activePort}`;
    const localhostOrigin = `http://localhost:${activePort}`;
    if (origin && origin !== 'null' && origin !== localOrigin && origin !== localhostOrigin) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    if (!this.wss) {
      socket.destroy();
      return;
    }
    this.wss.handleUpgrade(request, socket, head, (websocket) => {
      this.wss?.emit('connection', websocket, request);
    });
  }

  hasAlertOverlayClients(): boolean {
    for (const client of this.clients) {
      if (client.readyState === WebSocket.OPEN && client.clientType !== 'jar') {
        return true;
      }
    }
    return false;
  }

  setConfig(config: OverlayRuntimeConfig): void {
    this.config = config;
    this.broadcast({ type: 'config', config });
  }

  setJar(jar: PublicJar): void {
    this.jar = jar;
    this.broadcast({ type: 'jar', jar });
  }

  setGifts(gifts: readonly GiftCatalogItem[]): void {
    this.gifts = Array.isArray(gifts) ? [...gifts] : [];
  }

  setTtsDucking(active: boolean, level = 0.25): void {
    const safeLevel = clampNumber(level, 0.25, 0, 1);
    this.broadcast({
      type: 'tts:duck',
      active: Boolean(active),
      level: safeLevel
    });
  }

  broadcast(payload: OverlayWsMessage): void {
    const message = JSON.stringify(payload);
    for (const client of this.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(message);
      }
    }
  }

  private send(socket: WebSocket, payload: OverlayWsMessage): void {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(payload));
    }
  }

  getUrl(): string {
    return `http://127.0.0.1:${this.port}/overlay?token=${this.token}`;
  }

  getJarUrl(): string {
    return `http://127.0.0.1:${this.port}/jar?token=${this.token}`;
  }

  getJarTestUrl(): string {
    return `http://127.0.0.1:${this.port}/jar?token=${this.token}&test=1`;
  }

  async stop(): Promise<void> {
    this.stopHeartbeat();
    const pendingClients = [...this.clients];
    for (const client of pendingClients) {
      try {
        client.close();
      } catch {
        // Ignorado.
      }
    }
    this.clients.clear();
    if (pendingClients.length > 0) {
      const graceTimer = setTimeout(() => {
        for (const client of pendingClients) {
          if (client.readyState !== WebSocket.CLOSED) {
            try {
              client.terminate();
            } catch {
              // Ignorado.
            }
          }
        }
      }, 150);
      graceTimer.unref?.();
    }
    if (this.wss) {
      try {
        this.wss.close();
      } catch {
        // Ignorado.
      }
      this.wss = null;
    }
    if (!this.server) return;
    const server = this.server;
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = (): void => {
        if (settled) return;
        settled = true;
        resolve();
      };
      const closeTimer = setTimeout(() => {
        try {
          server.closeAllConnections?.();
        } catch {
          // Ignorado.
        }
        done();
      }, 200);
      closeTimer.unref?.();
      server.close(() => {
        clearTimeout(closeTimer);
        done();
      });
    });
    this.closeServerRef();
  }

  private closeServerRef(): void {
    this.server = null;
    this.port = null;
  }
}
