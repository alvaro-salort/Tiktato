import { EventEmitter } from 'node:events';
import type { TikTokLiveClient } from 'piratetok-live-js';
import { t, type AppLocale } from '../shared/i18n';
import type { NormalizedEvent, StreamEvent, TikTokStatus } from '../shared/types';
import { normalizeTikTokEvent } from './events';
import { detectSystemLanguage, detectSystemRegion } from './gifts-catalog';
import type { AppLogger } from './logger';

export const MAX_BACKLOG_CHAT = 5;
const MAX_SEEN_MSG_IDS = 2000;
const CHAT_DEDUP_WINDOW_MS = 3_000;

export function cleanUsername(input: unknown): string {
  return String(input || '')
    .trim()
    .replace(/^https?:\/\/(www\.)?tiktok\.com\//i, '')
    .replace(/^@/, '')
    .split(/[/?#]/)[0]
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .slice(0, 80);
}

export function friendlyError(error: unknown, locale: AppLocale = 'es'): string {
  const errObj = error && typeof error === 'object' ? (error as Record<string, unknown>) : null;
  const nestedError =
    errObj?.error && typeof errObj.error === 'object'
      ? (errObj.error as Record<string, unknown>)
      : null;

  const fallbackUnknown = t(locale, 'tiktok.err.unknown');
  const name = String(errObj?.name || errObj?.code || '');
  const message = String(
    errObj?.message ||
      nestedError?.message ||
      errObj?.reason ||
      (errObj ? name || fallbackUnknown : error) ||
      fallbackUnknown
  );

  if (/STREAM_SUSPENDED|suspendido/i.test(`${name} ${message}`)) {
    return t(locale, 'tiktok.err.suspended');
  }
  if (/UserNotFound|ProfileNotFound|user .* does not exist|profile not found/i.test(`${name} ${message}`)) {
    return t(locale, 'tiktok.err.userNotFound');
  }
  if (/HostNotOnline|UserOffline|not currently live|offline/i.test(`${name} ${message}`)) {
    return t(locale, 'tiktok.err.offline');
  }
  if (/AgeRestricted|18\+/i.test(`${name} ${message}`)) {
    return t(locale, 'tiktok.err.ageRestricted');
  }
  if (/SessionRequired/i.test(`${name} ${message}`)) {
    return t(locale, 'tiktok.err.sessionRequired');
  }
  if (/DeviceBlocked/i.test(`${name} ${message}`)) {
    return t(locale, 'tiktok.err.deviceBlocked');
  }
  if (/TikTokBlocked|429|rate|blocked/i.test(`${name} ${message}`)) {
    return t(locale, 'tiktok.err.rateLimited');
  }
  if (/TtwidMissing/i.test(`${name} ${message}`)) {
    return t(locale, 'tiktok.err.ttwidMissing');
  }
  if (/fetch|network|ECONN|ENOTFOUND|timeout/i.test(message)) {
    return t(locale, 'tiktok.err.network');
  }
  return message;
}

export function sessionCookie(sessionId?: string, ttTargetIdc?: string): string {
  if (!sessionId) return '';
  const parts = [`sessionid=${sessionId}`, `sid_tt=${sessionId}`];
  if (ttTargetIdc) parts.push(`tt-target-idc=${ttTargetIdc}`);
  return parts.join('; ');
}

export type ScrapeProfileFn = (
  username: string,
  proxy?: string,
  timeoutMs?: number,
  userAgent?: string,
  cookies?: string
) => Promise<{ roomId?: string | number } | null | undefined>;

export interface ResolveRoomIdOptions {
  scrapeProfile?: ScrapeProfileFn;
}

interface TikTokRoomApiResponse {
  statusCode?: number;
  data?: {
    user?: { roomId?: string | number; status?: number };
    liveRoom?: { status?: number };
  };
}

export async function resolveRoomId(
  username: string,
  cookie = '',
  options: ResolveRoomIdOptions = {}
): Promise<string> {
  const lang = detectSystemLanguage();
  const region = detectSystemRegion();
  const params = new URLSearchParams({
    aid: '1988',
    app_name: 'tiktok_web',
    device_platform: 'web_pc',
    app_language: lang,
    browser_language: lang,
    region,
    user_is_login: cookie ? 'true' : 'false',
    sourceType: '54',
    staleTime: '600000',
    uniqueId: username
  });
  const headers: Record<string, string> = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    Referer: 'https://www.tiktok.com/'
  };
  if (cookie) headers.Cookie = cookie;

  let apiError: unknown = null;
  try {
    const response = await fetch(`https://www.tiktok.com/api-live/user/room/?${params}`, {
      headers,
      signal: AbortSignal.timeout(12_000)
    });
    if (!response.ok) throw new Error(`TikTok respondió HTTP ${response.status}`);
    const body = (await response.json()) as TikTokRoomApiResponse;
    if (body.statusCode === 19881007) {
      const error = new Error(`user "${username}" does not exist`);
      error.name = 'UserNotFoundError';
      throw error;
    }
    if (body.statusCode !== 0) throw new Error(`TikTok API statusCode=${body.statusCode}`);
    const roomId = String(body.data?.user?.roomId || '');
    const userStatus = Number(body.data?.user?.status || 0);
    const liveStatus = Number(body.data?.liveRoom?.status || 0);
    if (!roomId || roomId === '0' || (userStatus !== 2 && liveStatus !== 2)) {
      const error = new Error(`user "${username}" is not currently live`);
      error.name = 'HostNotOnlineError';
      throw error;
    }
    return roomId;
  } catch (error) {
    if (
      error instanceof Error &&
      (error.name === 'UserNotFoundError' || error.name === 'HostNotOnlineError')
    ) {
      throw error;
    }
    apiError = error;
  }

  try {
    let scrapeProfileFn = options.scrapeProfile;
    if (typeof scrapeProfileFn !== 'function') {
      const mod = await import('piratetok-live-js');
      scrapeProfileFn = mod.scrapeProfile as unknown as ScrapeProfileFn;
    }
    if (typeof scrapeProfileFn === 'function') {
      const profile = await scrapeProfileFn(username, '', 12_000, headers['User-Agent'], cookie);
      const fallbackRoomId = String(profile?.roomId || '');
      if (fallbackRoomId && fallbackRoomId !== '0') {
        return fallbackRoomId;
      }
      const error = new Error(`user "${username}" is not currently live`);
      error.name = 'HostNotOnlineError';
      throw error;
    }
  } catch (fallbackError) {
    if (
      fallbackError instanceof Error &&
      (fallbackError.name === 'HostNotOnlineError' ||
        fallbackError.name === 'ProfileNotFoundError')
    ) {
      throw fallbackError;
    }
  }

  throw apiError instanceof Error ? apiError : new Error(`No se pudo resolver la sala de @${username}`);
}

export interface TikTokConnectArgs {
  username?: string;
  sessionId?: string;
  ttTargetIdc?: string;
  roomId?: string;
}

export interface TikTokServiceOptions {
  logger?: Pick<AppLogger, 'info' | 'warn' | 'error'> | Console;
  getLocale?: () => AppLocale;
}

export class TikTokService extends EventEmitter {
  private readonly logger: Pick<AppLogger, 'info' | 'warn' | 'error'> | Console;
  private readonly getLocale: () => AppLocale;
  private client: TikTokLiveClient | null = null;
  private status: TikTokStatus = {
    state: 'disconnected',
    username: '',
    roomId: '',
    message: 'Sin conexión',
    viewerCount: 0,
    paused: false,
    suspended: false,
    reconnecting: false,
    retryIn: 0
  };
  private intentionalDisconnect = false;
  private connectGen = 0;
  private pollingInFlight = false;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private pollTimeout: ReturnType<typeof setTimeout> | null = null;
  private lastConnectArgs: TikTokConnectArgs | null = null;
  private seenMsgIds = new Set<string>();
  private recentChatFingerprints = new Map<string, number>();
  private trackedRoomKey = '';
  private isBacklogPhase = false;
  private backlogBuffer: StreamEvent[] = [];
  private backlogScheduled = false;

  constructor({ logger, getLocale = () => 'es' }: TikTokServiceOptions = {}) {
    super();
    this.logger = logger || console;
    this.getLocale = getLocale;
    this.status.message = t(getLocale(), 'tiktok.status.disconnected');
  }

  getStatus(): TikTokStatus {
    return { ...this.status };
  }

  refreshLocale(): void {
    if (this.status.state === 'disconnected' && !this.status.reconnecting) {
      this.status = {
        ...this.status,
        message: t(this.getLocale(), 'tiktok.status.disconnected')
      };
    }
  }

  private setStatus(patch: Partial<TikTokStatus>): void {
    this.status = { ...this.status, ...patch };
    this.emit('status', this.getStatus());
  }

  private rememberMsgId(msgId: string): boolean {
    const id = String(msgId || '');
    if (!id) return false;
    if (this.seenMsgIds.has(id)) return true;
    this.seenMsgIds.add(id);
    if (this.seenMsgIds.size > MAX_SEEN_MSG_IDS) {
      const oldest = this.seenMsgIds.values().next().value;
      if (oldest !== undefined) this.seenMsgIds.delete(oldest);
    }
    return false;
  }

  beginBacklogWindow(): void {
    this.isBacklogPhase = true;
    this.backlogBuffer = [];
  }

  flushBacklog(): StreamEvent[] {
    this.backlogScheduled = false;
    if (!this.isBacklogPhase && this.backlogBuffer.length === 0) return [];
    this.isBacklogPhase = false;
    const pending = this.backlogBuffer.splice(0, this.backlogBuffer.length);
    const recent = pending.slice(-MAX_BACKLOG_CHAT);
    for (const event of recent) {
      this.emit('event', event);
    }
    return recent;
  }

  private cleanupClient(client: TikTokLiveClient | null): void {
    if (!client) return;
    try {
      client.removeAllListeners();
    } catch {
      // Ignorado.
    }
    try {
      client.disconnect();
    } catch {
      // Ignorado.
    }
  }

  private handleLiveEnded(): void {
    const client = this.client;
    this.client = null;
    this.cleanupClient(client);
    this.setStatus({
      state: 'disconnected',
      paused: false,
      reconnecting: false,
      retryIn: 0,
      message: t(this.getLocale(), 'tiktok.status.ended'),
      viewerCount: 0
    });
    if (!this.intentionalDisconnect && this.lastConnectArgs) {
      this.startPolling({ initialDelayMs: 3000 });
    }
  }

  handleControlEvent(data: unknown): void {
    const d = data && typeof data === 'object' ? (data as { action?: unknown }) : {};
    const action = Number(d.action ?? 0);
    const clean = this.status.username;
    if (action === 1) {
      this.setStatus({
        state: 'connected',
        paused: true,
        message: t(this.getLocale(), 'tiktok.status.paused')
      });
      this.emit('control', { action: 1, status: 'paused', data });
      return;
    }
    if (action === 2) {
      const loc = this.getLocale();
      this.setStatus({
        state: 'connected',
        paused: false,
        message: clean
          ? t(loc, 'tiktok.status.connectedUser', { user: clean })
          : t(loc, 'tiktok.status.connectedRoom', { roomId: this.status.roomId || '' })
      });
      this.emit('control', { action: 2, status: 'resumed', data });
      return;
    }
    if (action === 3) {
      this.handleLiveEnded();
      this.emit('control', { action: 3, status: 'ended', data });
      return;
    }
    if (action === 4) {
      const client = this.client;
      this.client = null;
      this.cleanupClient(client);
      this.setStatus({
        state: 'error',
        paused: false,
        suspended: true,
        message: t(this.getLocale(), 'tiktok.err.suspended'),
        viewerCount: 0
      });
      this.emit('control', { action: 4, status: 'suspended', data });
    }
  }

  private isDuplicateChat(event: StreamEvent, now: number): boolean {
    if (event.type !== 'chat') return false;
    const normalizedText = String(event.comment || event.message || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');
    if (!normalizedText) return false;

    const userId = String(event.userId || '').trim().toLowerCase();
    const username = String(event.username || '').trim().toLowerCase();
    const keys: string[] = [];
    if (username) keys.push(`u:${username}:${normalizedText}`);
    if (userId && userId !== username) keys.push(`id:${userId}:${normalizedText}`);
    if (keys.length === 0) return false;

    for (const key of keys) {
      const lastSeen = this.recentChatFingerprints.get(key);
      if (lastSeen !== undefined && now >= lastSeen && now - lastSeen < CHAT_DEDUP_WINDOW_MS) {
        return true;
      }
    }
    for (const key of keys) {
      this.recentChatFingerprints.delete(key);
      this.recentChatFingerprints.set(key, now);
    }
    if (this.recentChatFingerprints.size > 500) {
      for (const [entryKey, ts] of this.recentChatFingerprints.entries()) {
        if (now - ts >= CHAT_DEDUP_WINDOW_MS || this.recentChatFingerprints.size > 500) {
          this.recentChatFingerprints.delete(entryKey);
        } else {
          break;
        }
      }
    }
    return false;
  }

  ingestEvent(type: string, data: unknown, now = Date.now()): NormalizedEvent | null {
    const event = normalizeTikTokEvent(type, data, now, this.getLocale());
    if (!event) return null;

    if (event.type === 'imDelete') {
      for (const id of event.deleteMsgIds || []) {
        this.rememberMsgId(id);
      }
      if (this.backlogBuffer.length > 0) {
        const msgSet = new Set(event.deleteMsgIds || []);
        const userSet = new Set(event.deleteUserIds || []);
        this.backlogBuffer = this.backlogBuffer.filter(
          (item) => !(msgSet.has(item.msgId) || (item.userId && userSet.has(item.userId)))
        );
      }
      this.emit('event', event);
      return event;
    }

    const dedupKey =
      event.type === 'gift'
        ? event.msgId && event.msgId !== '0'
          ? `gift:${event.msgId}:${event.groupId || ''}:${event.giftId || event.giftName || ''}:${event.repeatCount}:${event.repeatEnd ? 1 : 0}:${event.createTime || ''}`
          : ''
        : event.msgId ||
          (event.type && (event.userId || event.username)
            ? `${event.type}:${event.userId || event.username}:${event.createTime || event.timestamp || ''}`
            : '');

    if (dedupKey && this.rememberMsgId(dedupKey)) {
      return null;
    }

    if (this.isDuplicateChat(event, now)) {
      return null;
    }

    const raw = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
    const common =
      raw.common && typeof raw.common === 'object'
        ? (raw.common as Record<string, unknown>)
        : {};
    const isHistorical = Boolean(raw.isHistory || common.isHistory);
    if (event.type === 'chat' && (this.isBacklogPhase || isHistorical)) {
      this.backlogBuffer.push(event);
      if (!this.backlogScheduled) {
        this.backlogScheduled = true;
        queueMicrotask(() => this.flushBacklog());
      }
      return event;
    }

    this.emit('event', event);
    return event;
  }

  private startPolling({ initialDelayMs = 0 }: { initialDelayMs?: number } = {}): void {
    this.stopPolling();
    if (this.status.state === 'connected') return;
    let secondsLeft = 20;

    const tick = (): void => {
      if (
        this.intentionalDisconnect ||
        !this.lastConnectArgs ||
        this.status.state === 'connected'
      ) {
        this.stopPolling();
        return;
      }
      this.setStatus({
        state: 'connecting',
        reconnecting: true,
        retryIn: secondsLeft,
        message: t(this.getLocale(), 'tiktok.status.pollingCountdown', { seconds: secondsLeft })
      });
    };

    const run = (): void => {
      if (this.status.state === 'connected') return;
      tick();
      this.pollTimer = setInterval(async () => {
        if (
          this.intentionalDisconnect ||
          !this.lastConnectArgs ||
          this.status.state === 'connected'
        ) {
          this.stopPolling();
          return;
        }
        if (this.pollingInFlight) return;
        this.pollingInFlight = true;

        try {
          secondsLeft -= 1;
          if (secondsLeft > 0) {
            tick();
            return;
          }

          secondsLeft = 20;
          const clean = cleanUsername(this.lastConnectArgs.username);
          if (!clean) return;
          const cookie = sessionCookie(
            this.lastConnectArgs.sessionId,
            this.lastConnectArgs.ttTargetIdc
          );
          const savedArgs = { ...this.lastConnectArgs };
          let latestRoomId: string | null = null;
          try {
            this.setStatus({
              state: 'connecting',
              reconnecting: true,
              retryIn: 0,
              message: t(this.getLocale(), 'tiktok.status.pollingChecking')
            });
            latestRoomId = await resolveRoomId(clean, cookie);
          } catch {
            // Ignorar fallos temporales de red o sala offline durante el sondeo
          }

          if (this.intentionalDisconnect || !this.lastConnectArgs) return;

          if (latestRoomId) {
            this.logger.info?.(
              `[tiktok] sala disponible detectada (${latestRoomId}), reconectando…`
            );
            try {
              await this.connect({ ...savedArgs, roomId: latestRoomId });
            } catch (error) {
              this.logger.warn?.('[tiktok] reconexión desde sondeo falló', error);
            }
            return;
          }
          tick();
        } finally {
          this.pollingInFlight = false;
        }
      }, 1000);
      this.pollTimer.unref?.();
    };

    if (initialDelayMs > 0) {
      this.pollTimeout = setTimeout(() => {
        this.pollTimeout = null;
        if (!this.intentionalDisconnect && this.status.state !== 'connected') {
          secondsLeft = Math.max(1, 20 - Math.round(initialDelayMs / 1000));
          run();
        }
      }, initialDelayMs);
      this.pollTimeout.unref?.();
    } else {
      run();
    }
  }

  private stopPolling(): void {
    if (this.pollTimeout !== null) {
      clearTimeout(this.pollTimeout);
      this.pollTimeout = null;
    }
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  async connect({ username, sessionId, ttTargetIdc, roomId }: TikTokConnectArgs): Promise<TikTokStatus> {
    const clean = cleanUsername(username);
    const manualRoom = String(roomId || '').trim();
    if (!clean && !manualRoom) throw new Error('Escribe un usuario de TikTok válido.');

    const nextRoomKey = `${clean.toLowerCase()}:${manualRoom}`;
    const isSameRoomTarget = this.trackedRoomKey === nextRoomKey && Boolean(nextRoomKey);

    await this.disconnect({ preserveHistory: isSameRoomTarget });
    if (!isSameRoomTarget) {
      this.seenMsgIds.clear();
      this.recentChatFingerprints.clear();
      this.trackedRoomKey = nextRoomKey;
    }

    this.intentionalDisconnect = false;
    const gen = ++this.connectGen;
    const isStale = (): boolean => gen !== this.connectGen || this.intentionalDisconnect;

    this.lastConnectArgs = { username: clean, sessionId, ttTargetIdc, roomId: manualRoom };
    this.beginBacklogWindow();
    this.setStatus({
      state: 'connecting',
      username: clean,
      roomId: manualRoom,
      reconnecting: false,
      retryIn: 0,
      message: manualRoom
        ? t(this.getLocale(), 'tiktok.status.connectingRoom', { roomId: manualRoom })
        : t(this.getLocale(), 'tiktok.status.connectingUser', { user: clean }),
      viewerCount: 0,
      paused: false,
      suspended: false
    });

    let client: TikTokLiveClient | null = null;
    try {
      const mod = await import('piratetok-live-js');
      if (isStale()) return this.getStatus();

      const { TikTokLiveClient: ClientCtor, EventType } = mod;
      if (!ClientCtor || !EventType) {
        throw new Error('La librería de TikTok no expone TikTokLiveClient.');
      }

      client = new ClientCtor(clean || 'manual');
      if (typeof client.language === 'function') client.language('es');
      const cookie = sessionCookie(sessionId, ttTargetIdc);
      if (cookie) client.cookies(cookie);
      this.client = client;

      client.on(EventType.gift, (data) => {
        if (!isStale()) this.ingestEvent('gift', data);
      });
      client.on(EventType.chat, (data) => {
        if (!isStale()) this.ingestEvent('chat', data);
      });
      if (EventType.barrage) {
        client.on(EventType.barrage, (data) => {
          if (!isStale()) this.ingestEvent('barrage', data);
        });
      }
      client.on(EventType.follow, (data) => {
        if (!isStale()) this.ingestEvent('follow', data);
      });
      client.on(EventType.share, (data) => {
        if (!isStale()) this.ingestEvent('share', data);
      });
      client.on(EventType.like, (data) => {
        if (!isStale()) this.ingestEvent('like', data);
      });
      if (EventType.join) {
        client.on(EventType.join, (data) => {
          if (!isStale()) this.ingestEvent('join', data);
        });
      }
      if (EventType.subNotify) {
        client.on(EventType.subNotify, (data) => {
          if (!isStale()) this.ingestEvent('subNotify', data);
        });
      }
      if (EventType.subscriptionNotify) {
        client.on(EventType.subscriptionNotify, (data) => {
          if (!isStale()) this.ingestEvent('subscriptionNotify', data);
        });
      }
      if (EventType.imDelete) {
        client.on(EventType.imDelete, (data) => {
          if (!isStale()) this.ingestEvent('imDelete', data);
        });
      }
      if (EventType.control) {
        client.on(EventType.control, (data) => {
          if (!isStale()) this.handleControlEvent(data);
        });
      }
      client.on(EventType.roomUserSeq, (data) => {
        if (isStale()) return;
        const d = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
        const count = Number(d.viewerCount ?? d.totalUser ?? 0);
        if (Number.isFinite(count)) this.setStatus({ viewerCount: count });
      });
      client.on(EventType.liveEnded, () => {
        if (!isStale()) this.handleLiveEnded();
      });
      client.on(EventType.reconnecting, () => {
        if (isStale()) return;
        this.beginBacklogWindow();
        this.setStatus({ state: 'connecting', message: t(this.getLocale(), 'tiktok.status.reconnecting') });
      });
      client.on(EventType.disconnected, () => {
        if (isStale()) return;
        const currentClient = this.client;
        this.client = null;
        this.cleanupClient(currentClient || client);
        if (!this.intentionalDisconnect && !this.status.suspended) {
          this.setStatus({
            state: 'disconnected',
            paused: false,
            reconnecting: false,
            retryIn: 0,
            message: t(this.getLocale(), 'tiktok.status.closed'),
            viewerCount: 0
          });
          if (this.lastConnectArgs) {
            this.startPolling({ initialDelayMs: 3000 });
          }
        }
      });
      client.on('error', (error) => {
        if (isStale()) return;
        this.logger.error?.('[tiktok] error de conexión', error);
        if (this.status.state === 'connected') {
          this.setStatus({
            state: 'error',
            message: friendlyError(error, this.getLocale())
          });
        }
      });

      let resolvedRoom = manualRoom;
      if (!resolvedRoom && clean) {
        try {
          resolvedRoom = await resolveRoomId(clean, cookie);
          this.logger.info?.(`[tiktok] sala resuelta: ${resolvedRoom}`);
        } catch (error) {
          if (isStale()) {
            this.cleanupClient(client);
            if (this.client === client) this.client = null;
            return this.getStatus();
          }
          if (
            error instanceof Error &&
            (error.name === 'HostNotOnlineError' || error.name === 'UserNotFoundError')
          ) {
            throw error;
          }
          this.logger.warn?.('[tiktok] no se pudo resolver la sala', error);
        }
      }

      if (isStale()) {
        this.cleanupClient(client);
        if (this.client === client) this.client = null;
        return this.getStatus();
      }

      const connectedRoomId = String(await client.connect(resolvedRoom || undefined));
      if (isStale()) {
        this.cleanupClient(client);
        if (this.client === client) this.client = null;
        return this.getStatus();
      }

      if (this.status.roomId && this.status.roomId !== connectedRoomId) {
        this.seenMsgIds.clear();
        this.recentChatFingerprints.clear();
      }
      this.trackedRoomKey = `${clean.toLowerCase()}:${manualRoom}`;
      this.setStatus({
        state: 'connected',
        roomId: connectedRoomId,
        paused: false,
        suspended: false,
        reconnecting: false,
        retryIn: 0,
        message: clean
          ? t(this.getLocale(), 'tiktok.status.connectedUser', { user: clean })
          : t(this.getLocale(), 'tiktok.status.connectedRoom', { roomId: connectedRoomId }),
        viewerCount: 0
      });
      this.logger.info?.(
        `[tiktok] conectado a ${clean ? `@${clean}` : 'sala manual'} roomId=${connectedRoomId}`
      );
      this.stopPolling();
      return this.getStatus();
    } catch (error) {
      this.cleanupClient(client);
      if (this.client === client) this.client = null;
      if (isStale()) {
        return this.getStatus();
      }
      const message = friendlyError(error, this.getLocale());
      this.setStatus({ state: 'error', reconnecting: false, retryIn: 0, message });
      this.logger.error?.('[tiktok] no se pudo conectar', error);
      if (!this.intentionalDisconnect && this.lastConnectArgs) {
        this.startPolling({ initialDelayMs: 3000 });
      }
      throw new Error(message);
    }
  }

  async disconnect({ preserveHistory = false }: { preserveHistory?: boolean } = {}): Promise<void> {
    this.connectGen += 1;
    this.intentionalDisconnect = true;
    this.stopPolling();
    this.lastConnectArgs = null;
    this.isBacklogPhase = false;
    this.backlogBuffer = [];
    if (!preserveHistory) {
      this.seenMsgIds.clear();
      this.recentChatFingerprints.clear();
      this.trackedRoomKey = '';
    }
    const client = this.client;
    this.client = null;
    this.cleanupClient(client);
    if (this.status.state !== 'disconnected' || this.status.reconnecting) {
      this.setStatus({
        state: 'disconnected',
        roomId: '',
        paused: false,
        suspended: false,
        reconnecting: false,
        retryIn: 0,
        message: t(this.getLocale(), 'tiktok.status.disconnected'),
        viewerCount: 0
      });
    }
  }
}
