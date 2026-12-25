import crypto from 'node:crypto';
import http from 'node:http';
import { t, type AppLocale } from '../shared/i18n';
import type { DiscordConfig } from '../shared/types';

export const DISCORD_CLIENT_ID = '1583004108712058985';
export const DISCORD_SCOPE = 'webhook.incoming';
export const DISCORD_REDIRECT_PORT = 53682;
export const DISCORD_REDIRECT_URI = `http://127.0.0.1:${DISCORD_REDIRECT_PORT}/callback`;
export const DISCORD_AUTHORIZE_URL = 'https://discord.com/oauth2/authorize';
export const DISCORD_TOKEN_URL = 'https://discord.com/api/oauth2/token';
export const DISCORD_DEFAULT_MESSAGE = '🔴 ¡{usuario} está en vivo en TikTok! {url}';

export function getDiscordDefaultMessage(locale: AppLocale = 'es'): string {
  return t(locale, 'discord.defaultMessage');
}

export function isBuiltinDiscordDefault(message: string | undefined): boolean {
  const clean = String(message || '').trim();
  if (!clean) return true;
  return (
    clean === DISCORD_DEFAULT_MESSAGE ||
    clean === getDiscordDefaultMessage('es') ||
    clean === getDiscordDefaultMessage('en') ||
    clean === getDiscordDefaultMessage('pt')
  );
}
export const DISCORD_NOTIFY_WINDOW_MS = 30 * 60 * 1000;
export const DISCORD_OAUTH_TIMEOUT_MS = 2 * 60 * 1000;
const SEND_TIMEOUT_MS = 8000;
const MAX_RETRY_WAIT_MS = 10_000;
const MAX_MESSAGE_LENGTH = 1500;

export type FetchLike = typeof fetch;

export type DiscordErrorCode =
  | 'port-busy'
  | 'cancelled'
  | 'timeout'
  | 'exchange-failed'
  | 'invalid-webhook';

export class DiscordError extends Error {
  code: DiscordErrorCode;
  constructor(code: DiscordErrorCode, message: string) {
    super(message);
    this.name = 'DiscordError';
    this.code = code;
  }
}

// --- PKCE / URL ---

function base64Url(buffer: Buffer): string {
  return buffer.toString('base64url');
}

export function createCodeChallenge(verifier: string): string {
  return base64Url(crypto.createHash('sha256').update(verifier).digest());
}

export function generatePkce(): { verifier: string; challenge: string } {
  const verifier = base64Url(crypto.randomBytes(48));
  return { verifier, challenge: createCodeChallenge(verifier) };
}

export function generateState(): string {
  return base64Url(crypto.randomBytes(24));
}

export function buildAuthorizeUrl({
  state,
  challenge,
  redirectUri = DISCORD_REDIRECT_URI
}: {
  state: string;
  challenge: string;
  redirectUri?: string;
}): string {
  const url = new URL(DISCORD_AUTHORIZE_URL);
  url.searchParams.set('client_id', DISCORD_CLIENT_ID);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('scope', DISCORD_SCOPE);
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
}

// --- Webhook helpers ---

const WEBHOOK_RE = /^https:\/\/(?:discord|discordapp)\.com\/api\/(?:v\d+\/)?webhooks\/\d+\/[A-Za-z0-9._-]+$/;

export function isValidWebhookUrl(value: unknown): value is string {
  return typeof value === 'string' && WEBHOOK_RE.test(value.trim());
}

/** Versión segura para logs: nunca incluye el token del webhook. */
export function redactWebhookUrl(value: string): string {
  const match = /\/webhooks\/(\d+)\//.exec(value);
  return match ? `webhook ${match[1]}` : 'webhook';
}

export function formatLiveMessage(
  template: string,
  { usuario, url }: { usuario: string; url: string },
  mentionEveryone = false,
  locale: AppLocale = 'es'
): string {
  const base = (template || '').trim() || getDiscordDefaultMessage(locale);
  const text = base
    .replace(/\{usuario\}/g, usuario)
    .replace(/\{user\}/g, usuario)
    .replace(/\{url\}/g, url);
  const full = mentionEveryone ? `@everyone ${text}` : text;
  return full.slice(0, MAX_MESSAGE_LENGTH);
}

export function liveUrl(username: string): string {
  return `https://www.tiktok.com/@${username}/live`;
}

export function shouldNotify(
  lastNotifiedAt: number,
  now: number,
  {
    roomId = '',
    lastNotifiedRoomId = '',
    windowMs = DISCORD_NOTIFY_WINDOW_MS
  }: { roomId?: string; lastNotifiedRoomId?: string; windowMs?: number } = {}
): boolean {
  const cleanRoom = String(roomId || '').trim();
  if (cleanRoom) {
    return cleanRoom !== String(lastNotifiedRoomId || '').trim();
  }
  return !(lastNotifiedAt > 0 && now >= lastNotifiedAt && now - lastNotifiedAt < windowMs);
}

export interface SendResult {
  ok: boolean;
  status: number;
  /** El webhook ya no existe o no es válido (404/401): hay que marcarlo desconectado. */
  gone: boolean;
  error?: string;
}

export async function sendWebhook(
  webhookUrl: string,
  content: string,
  {
    mentionEveryone = false,
    fetchImpl = fetch,
    timeoutMs = SEND_TIMEOUT_MS,
    sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
  }: {
    mentionEveryone?: boolean;
    fetchImpl?: FetchLike;
    timeoutMs?: number;
    sleep?: (ms: number) => Promise<void>;
  } = {}
): Promise<SendResult> {
  if (!isValidWebhookUrl(webhookUrl)) {
    return { ok: false, status: 0, gone: false, error: 'URL de webhook inválida.' };
  }
  const body = JSON.stringify({
    content,
    username: 'TikTato',
    allowed_mentions: { parse: mentionEveryone ? ['everyone'] : [] }
  });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetchImpl(webhookUrl.trim(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (response.status === 429 && attempt === 0) {
        let waitMs = 1000;
        try {
          const data = (await response.json()) as { retry_after?: unknown };
          const seconds = Number(data.retry_after);
          if (Number.isFinite(seconds) && seconds >= 0) waitMs = seconds * 1000;
        } catch {
          // Cuerpo no JSON: usa la espera por defecto.
        }
        await sleep(Math.min(waitMs, MAX_RETRY_WAIT_MS));
        continue;
      }
      if (response.ok) return { ok: true, status: response.status, gone: false };
      const gone = response.status === 404 || response.status === 401;
      return {
        ok: false,
        status: response.status,
        gone,
        error: gone ? 'El webhook ya no existe.' : `Discord respondió ${response.status}.`
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { ok: false, status: 0, gone: false, error: `No se pudo contactar a Discord: ${message}` };
    }
  }
  return { ok: false, status: 429, gone: false, error: 'Discord limitó los envíos (429).' };
}

// --- OAuth2 ---

export interface OAuthCallbackHandle {
  promise: Promise<string>;
  close: () => void;
}

function htmlPage(title: string, text: string, locale: AppLocale = 'es'): string {
  return `<!doctype html><html lang="${locale}"><meta charset="utf-8"><title>TikTato</title><body style="font-family:system-ui,sans-serif;text-align:center;margin-top:20vh"><h2>${title}</h2><p>${text}</p></body></html>`;
}

/**
 * Servidor http local temporal que espera el redirect de Discord.
 * Resuelve con el `code`; rechaza con DiscordError (port-busy, cancelled, timeout).
 */
export function waitForOAuthCallback({
  state,
  port = DISCORD_REDIRECT_PORT,
  timeoutMs = DISCORD_OAUTH_TIMEOUT_MS,
  onListening,
  locale = 'es'
}: {
  state: string;
  port?: number;
  timeoutMs?: number;
  onListening?: (port: number) => void;
  locale?: AppLocale;
}): OAuthCallbackHandle {
  let server: http.Server | null = null;
  let timer: NodeJS.Timeout | null = null;
  let settle: (fn: () => void) => void = (fn) => fn();
  let finished = false;

  const close = (): void => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (server) {
      server.close();
      server.closeAllConnections?.();
      server = null;
    }
  };

  const promise = new Promise<string>((resolve, reject) => {
    settle = (fn) => {
      if (finished) return;
      finished = true;
      close();
      fn();
    };
    const srv = http.createServer((req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      if (url.pathname !== '/callback') {
        res.writeHead(404).end();
        return;
      }
      const send = (code: number, title: string, text: string): void => {
        res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' });
        res.end(htmlPage(title, text, locale));
      };
      if (url.searchParams.get('state') !== state) {
        // No cancela el flujo: puede ser una petición ajena.
        send(400, t(locale, 'discord.oauth.invalidTitle'), t(locale, 'discord.oauth.invalidBody'));
        return;
      }
      const error = url.searchParams.get('error');
      if (error) {
        send(
          200,
          t(locale, 'discord.oauth.cancelledTitle'),
          t(locale, 'discord.oauth.cancelledBody')
        );
        settle(() =>
          reject(
            new DiscordError(
              'cancelled',
              error === 'access_denied'
                ? t(locale, 'discord.oauth.deniedError')
                : t(locale, 'discord.oauth.discordError', { error })
            )
          )
        );
        return;
      }
      const code = url.searchParams.get('code');
      if (!code) {
        send(400, t(locale, 'discord.oauth.invalidTitle'), t(locale, 'discord.oauth.missingCode'));
        return;
      }
      send(200, t(locale, 'discord.oauth.successTitle'), t(locale, 'discord.oauth.successBody'));
      settle(() => resolve(code));
    });
    server = srv;
    srv.on('error', (err: NodeJS.ErrnoException) => {
      settle(() =>
        reject(
          new DiscordError(
            err.code === 'EADDRINUSE' ? 'port-busy' : 'exchange-failed',
            err.code === 'EADDRINUSE'
              ? t(locale, 'discord.oauth.portBusy', { port })
              : t(locale, 'discord.oauth.serverError', { message: err.message })
          )
        )
      );
    });
    srv.listen(port, '127.0.0.1', () => {
      const address = srv.address();
      if (onListening && address && typeof address === 'object') onListening(address.port);
    });
    timer = setTimeout(() => {
      settle(() => reject(new DiscordError('timeout', t(locale, 'discord.oauth.timeout'))));
    }, timeoutMs);
  });

  return { promise, close: () => settle(() => undefined) };
}

export interface WebhookGrant {
  url: string;
  name: string;
}

export async function exchangeCodeForWebhook({
  code,
  verifier,
  redirectUri = DISCORD_REDIRECT_URI,
  fetchImpl = fetch
}: {
  code: string;
  verifier: string;
  redirectUri?: string;
  fetchImpl?: FetchLike;
}): Promise<WebhookGrant> {
  let response: Response;
  try {
    response = await fetchImpl(DISCORD_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        code_verifier: verifier,
        client_id: DISCORD_CLIENT_ID,
        redirect_uri: redirectUri
      }).toString(),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS)
    });
  } catch {
    throw new DiscordError('exchange-failed', 'No se pudo contactar a Discord.');
  }
  if (!response.ok) {
    throw new DiscordError('exchange-failed', `Discord rechazó la autorización (${response.status}).`);
  }
  const data = (await response.json().catch(() => null)) as {
    webhook?: { url?: unknown; name?: unknown };
  } | null;
  const webhook = data?.webhook;
  if (!webhook || !isValidWebhookUrl(webhook.url)) {
    throw new DiscordError('invalid-webhook', 'Discord no devolvió un webhook válido.');
  }
  // Se descartan access/refresh tokens: solo se conserva el webhook.
  return { url: webhook.url.trim(), name: typeof webhook.name === 'string' ? webhook.name.slice(0, 100) : '' };
}

export async function connectDiscord({
  openExternal,
  fetchImpl = fetch,
  port = DISCORD_REDIRECT_PORT,
  timeoutMs = DISCORD_OAUTH_TIMEOUT_MS,
  locale = 'es'
}: {
  openExternal: (url: string) => Promise<void> | void;
  fetchImpl?: FetchLike;
  port?: number;
  timeoutMs?: number;
  locale?: AppLocale;
}): Promise<WebhookGrant> {
  const { verifier, challenge } = generatePkce();
  const state = generateState();
  let listening: (value: number) => void = () => undefined;
  const ready = new Promise<number>((resolve) => {
    listening = resolve;
  });
  const handle = waitForOAuthCallback({ state, port, timeoutMs, onListening: listening, locale });
  try {
    const bound = await Promise.race([ready, handle.promise.then(() => 0)]);
    const redirectUri = port === DISCORD_REDIRECT_PORT ? DISCORD_REDIRECT_URI : `http://127.0.0.1:${bound}/callback`;
    await openExternal(buildAuthorizeUrl({ state, challenge, redirectUri }));
    const code = await handle.promise;
    return await exchangeCodeForWebhook({ code, verifier, redirectUri, fetchImpl });
  } finally {
    handle.close();
  }
}

export function createDefaultDiscord(): DiscordConfig {
  return {
    webhookUrl: '',
    channelName: '',
    enabled: true,
    message: DISCORD_DEFAULT_MESSAGE,
    mentionEveryone: false,
    lastNotifiedAt: 0,
    lastNotifiedRoomId: ''
  };
}

export function normalizeDiscord(input: unknown): DiscordConfig {
  const d = createDefaultDiscord();
  const s = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const last = Number(s.lastNotifiedAt);
  const lastRoom = typeof s.lastNotifiedRoomId === 'string' ? s.lastNotifiedRoomId.trim().slice(0, 64) : '';
  return {
    webhookUrl: isValidWebhookUrl(s.webhookUrl) ? s.webhookUrl.trim() : '',
    channelName: String(s.channelName || '').slice(0, 100),
    enabled: s.enabled !== false,
    message:
      typeof s.message === 'string' && s.message.trim()
        ? s.message.slice(0, MAX_MESSAGE_LENGTH)
        : d.message,
    mentionEveryone: s.mentionEveryone === true,
    lastNotifiedAt: Number.isFinite(last) && last > 0 ? last : 0,
    lastNotifiedRoomId: lastRoom
  };
}
