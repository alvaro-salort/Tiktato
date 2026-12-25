import { SoundEngine } from '../shared/audio-engine';
import { getBuiltinSoundMeta, normalizeLanguagePreference, resolveLanguagePreference, t } from '../shared/i18n';
import type {} from '../shared/ipc';
import type {
  AlertPayload,
  AppLocale,
  EventType,
  OverlayRuntimeConfig,
  OverlayWsMessage,
  StudioBg
} from '../shared/types';
import { clampNumber, formatNumber, isSafeImageUrl } from '../shared/utils';

const params = new URLSearchParams(location.search);
const token = params.get('token') || '';
const isStudioMode = params.get('studio') === '1';
const initialBg = params.get('bg') || '';
const urlLang = params.get('lang');
let currentLocale: AppLocale = urlLang
  ? resolveLanguagePreference(normalizeLanguagePreference(urlLang))
  : 'es';

const audio = new SoundEngine();
const queue: AlertPayload[] = [];
let active = false;
let socket: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let statusTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectAttempt = 0;
let configRetryAttempt = 0;

let config: OverlayRuntimeConfig = {
  accent: '#ff3d81',
  position: 'bottom',
  showGiftImage: true,
  durationMs: 5000,
  masterVolume: 0.8,
  language: currentLocale
};

function getEventLabels(locale: AppLocale): Record<EventType, string> {
  return {
    gift: t(locale, 'ov.label.gift'),
    follow: t(locale, 'ov.label.follow'),
    share: t(locale, 'ov.label.share'),
    like: t(locale, 'ov.label.like'),
    subscribe: t(locale, 'ov.label.subscribe'),
    join: t(locale, 'ov.label.join'),
    chat: t(locale, 'ov.label.chat')
  };
}

let LABELS: Record<EventType, string> = getEventLabels(currentLocale);

function applyOverlayLocale(locale: AppLocale): void {
  currentLocale = locale;
  LABELS = getEventLabels(locale);
  document.documentElement.lang = locale;

  const dragEl = document.querySelector<HTMLElement>('.studio-hud-drag');
  if (dragEl) dragEl.title = t(locale, 'ov.hud.dragTitle');

  const bgBtns: Array<[string, Parameters<typeof t>[1], Parameters<typeof t>[1]]> = [
    ['green', 'ov.hud.green', 'ov.hud.greenTitle'],
    ['blue', 'ov.hud.blue', 'ov.hud.blueTitle'],
    ['magenta', 'ov.hud.magenta', 'ov.hud.magentaTitle'],
    ['dark', 'ov.hud.dark', 'ov.hud.darkTitle'],
    ['transparent', 'ov.hud.transparent', 'ov.hud.transparentTitle']
  ];
  for (const [bg, labelKey, titleKey] of bgBtns) {
    const btn = document.querySelector<HTMLElement>(`[data-bg="${bg}"]`);
    if (btn) {
      btn.textContent = t(locale, labelKey);
      btn.title = t(locale, titleKey);
    }
  }
  const testBtn = document.querySelector<HTMLElement>('#btnStudioTestAlert');
  if (testBtn) {
    testBtn.textContent = t(locale, 'ov.hud.testAlert');
    testBtn.title = t(locale, 'ov.hud.testAlertTitle');
  }
  const closeBtn = document.querySelector<HTMLElement>('#btnStudioClose');
  if (closeBtn) {
    closeBtn.textContent = t(locale, 'ov.hud.close');
    closeBtn.title = t(locale, 'ov.hud.closeTitle');
  }
}

const VALID_STUDIO_BGS: readonly StudioBg[] = ['green', 'blue', 'magenta', 'dark', 'transparent'];
const CHROMA_CLASSES = ['studio-bg-green', 'studio-bg-blue', 'studio-bg-magenta', 'studio-bg-dark'];

const stage = document.querySelector<HTMLElement>('#stage');
const card = document.querySelector<HTMLElement>('#card');
const statusEl = document.querySelector<HTMLElement>('#status');
const eventLabelEl = document.querySelector<HTMLElement>('#eventLabel');
const coinsEl = document.querySelector<HTMLElement>('#coins');
const usernameEl = document.querySelector<HTMLElement>('#username');
const detailEl = document.querySelector<HTMLElement>('#detail');
const soundLineEl = document.querySelector<HTMLElement>('#soundLine');
const soundNameEl = document.querySelector<HTMLElement>('#soundName');
const avatarEl = document.querySelector<HTMLImageElement>('#avatar');
const avatarFallbackEl = document.querySelector<HTMLElement>('#avatarFallback');
const giftWrapEl = document.querySelector<HTMLElement>('#giftWrap');
const giftImageEl = document.querySelector<HTMLImageElement>('#giftImage');
const studioHud = document.querySelector<HTMLElement>('#studioHud');

const imageLoadTokens = new WeakMap<HTMLImageElement, number>();

function isHexAccent(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{3,8}$/i.test(value.trim());
}

function normalizeStudioBg(bg: unknown): StudioBg {
  const mode = String(bg || 'transparent').trim().toLowerCase();
  return (VALID_STUDIO_BGS as readonly string[]).includes(mode) ? (mode as StudioBg) : 'transparent';
}

function applyStudioBackground(bg: unknown): void {
  const mode = normalizeStudioBg(bg);
  document.body.classList.remove(...CHROMA_CLASSES);
  if (mode !== 'transparent') {
    document.body.classList.add(`studio-bg-${mode}`);
  }
  document.querySelectorAll<HTMLElement>('[data-bg]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.bg === mode);
  });
}

function closeStudioWindow(): void {
  if (window.tiktatoStudio?.close) {
    window.tiktatoStudio.close();
    return;
  }
  window.close?.();
}

function createSampleAlert(seed = 0): AlertPayload {
  const coinName = getBuiltinSoundMeta('builtin:coin', currentLocale)?.name || 'Coin';
  const sparkleName = getBuiltinSoundMeta('builtin:sparkle', currentLocale)?.name || 'Sparkle';
  const chimeName = getBuiltinSoundMeta('builtin:chime', currentLocale)?.name || 'Chime';
  const samples: AlertPayload[] = [
    {
      id: `preview-gift-${Date.now()}`,
      type: 'gift',
      username: 'tiktato_fan',
      displayName: t(currentLocale, 'ov.sample.preview'),
      avatarUrl: '',
      giftId: '11046',
      giftName: t(currentLocale, 'ov.jar.sampleGalaxy'),
      giftImageUrl: '',
      coins: 1000,
      repeatCount: 1,
      streakDelta: 1,
      message: '',
      createdAt: new Date().toISOString(),
      test: true,
      ruleId: 'preview',
      sound: {
        id: 'builtin:coin',
        name: coinName,
        kind: 'builtin',
        key: 'coin',
        url: '',
        volume: 1,
        repeat: 1
      }
    },
    {
      id: `preview-rose-${Date.now()}`,
      type: 'gift',
      username: 'combo_fan',
      displayName: 'Combo Master',
      avatarUrl: '',
      giftId: '5655',
      giftName: t(currentLocale, 'ov.jar.sampleRose'),
      giftImageUrl: '',
      coins: 10,
      repeatCount: 10,
      streakDelta: 10,
      message: '',
      createdAt: new Date().toISOString(),
      test: true,
      ruleId: 'preview',
      sound: {
        id: 'builtin:sparkle',
        name: sparkleName,
        kind: 'builtin',
        key: 'sparkle',
        url: '',
        volume: 1,
        repeat: 1
      }
    },
    {
      id: `preview-follow-${Date.now()}`,
      type: 'follow',
      username: 'nuevo_seguidor',
      displayName: t(currentLocale, 'ov.sample.newFollower'),
      avatarUrl: '',
      giftId: '',
      giftName: '',
      giftImageUrl: '',
      coins: 0,
      repeatCount: 1,
      streakDelta: 1,
      message: '',
      createdAt: new Date().toISOString(),
      test: true,
      ruleId: 'preview',
      sound: {
        id: 'builtin:chime',
        name: chimeName,
        kind: 'builtin',
        key: 'chime',
        url: '',
        volume: 1,
        repeat: 1
      }
    }
  ];
  return samples[seed % samples.length];
}

let sampleCounter = 0;

function setupStudioMode(): void {
  if (initialBg) {
    applyStudioBackground(initialBg);
  }
  if (!isStudioMode) return;

  if (studioHud) {
    studioHud.hidden = false;
    studioHud.classList.add('is-peeking');
    setTimeout(() => {
      studioHud.classList.remove('is-peeking');
    }, 2600);
  }
  applyStudioBackground(initialBg || 'green');

  studioHud?.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const bgBtn = target.closest<HTMLElement>('[data-bg]');
    if (bgBtn) {
      applyStudioBackground(bgBtn.dataset.bg);
      return;
    }

    if (target.closest('#btnStudioTestAlert')) {
      void audio.unlock().catch(() => {});
      enqueue(createSampleAlert(sampleCounter));
      sampleCounter += 1;
      return;
    }

    if (target.closest('#btnStudioClose')) {
      closeStudioWindow();
    }
  });
}

function applyConfig(nextConfig: Partial<OverlayRuntimeConfig> | null | undefined): void {
  if (!nextConfig || typeof nextConfig !== 'object') return;
  const accent = isHexAccent(nextConfig.accent) ? nextConfig.accent.trim() : config.accent;
  const position = nextConfig.position === 'top' || nextConfig.position === 'bottom'
    ? nextConfig.position
    : config.position;
  const showGiftImage =
    typeof nextConfig.showGiftImage === 'boolean' ? nextConfig.showGiftImage : config.showGiftImage;
  const durationMs = clampNumber(nextConfig.durationMs, config.durationMs, 1500, 30_000);
  const masterVolume = clampNumber(nextConfig.masterVolume, config.masterVolume, 0, 1.5);
  const nextLocale: AppLocale =
    nextConfig.language === 'es' || nextConfig.language === 'en' || nextConfig.language === 'pt'
      ? nextConfig.language
      : currentLocale;

  config = {
    accent,
    position,
    showGiftImage,
    durationMs,
    masterVolume,
    language: nextLocale
  };

  if (nextLocale !== currentLocale) {
    applyOverlayLocale(nextLocale);
  }

  document.documentElement.style.setProperty('--accent', config.accent);
  document.documentElement.style.setProperty('--duration', `${config.durationMs}ms`);
  stage?.classList.toggle('position-top', config.position === 'top');
}

function showStatus(message: string, kind: '' | 'is-live' | 'is-error' = ''): void {
  if (!statusEl) return;
  statusEl.textContent = message;
  statusEl.className = `status is-visible ${kind}`.trim();
  if (statusTimer !== null) clearTimeout(statusTimer);
  if (kind !== 'is-error') {
    statusTimer = setTimeout(() => {
      statusEl.classList.remove('is-visible');
    }, 4500);
  }
}

function setImage(
  element: HTMLImageElement | null,
  url: string,
  fallback: HTMLElement | null
): void {
  if (!element) return;
  const loadToken = (imageLoadTokens.get(element) || 0) + 1;
  imageLoadTokens.set(element, loadToken);

  element.hidden = true;
  element.removeAttribute('src');
  if (fallback) fallback.hidden = false;

  const safeUrl = isSafeImageUrl(url) ? url.trim() : '';
  if (!safeUrl) {
    element.onload = null;
    element.onerror = null;
    return;
  }

  element.onload = () => {
    if (imageLoadTokens.get(element) !== loadToken) return;
    element.hidden = false;
    if (fallback) fallback.hidden = true;
  };
  element.onerror = () => {
    if (imageLoadTokens.get(element) !== loadToken) return;
    element.hidden = true;
    if (fallback) fallback.hidden = false;
  };
  element.src = safeUrl;
}

function renderDetail(container: HTMLElement | null, alert: AlertPayload): void {
  if (!container) return;
  if (alert.type === 'gift') {
    const count = Math.max(1, Math.round(Number(alert.repeatCount) || 1));
    const giftStrong = document.createElement('strong');
    giftStrong.textContent = alert.giftName || t(currentLocale, 'common.aGift');
    const nodes: Node[] = [document.createTextNode(t(currentLocale, 'ov.detail.sent')), giftStrong];
    if (count > 1) {
      nodes.push(document.createTextNode(` ×${formatNumber(count, currentLocale)}`));
    }
    container.replaceChildren(...nodes);
    return;
  }

  if (alert.type === 'follow') {
    container.textContent = t(currentLocale, 'ov.detail.followed');
    return;
  }
  if (alert.type === 'share') {
    container.textContent = t(currentLocale, 'ov.detail.shared');
    return;
  }
  if (alert.type === 'subscribe') {
    container.textContent = t(currentLocale, 'ov.detail.subscribed');
    return;
  }
  if (alert.type === 'join') {
    container.textContent = t(currentLocale, 'ov.detail.joined');
    return;
  }
  if (alert.type === 'chat') {
    const text = String(alert.comment || alert.message || '').trim();
    container.textContent = text || t(currentLocale, 'ov.detail.messageFallback');
    return;
  }

  const likes = Math.max(1, Math.round(Number(alert.repeatCount) || 1));
  container.textContent = t(currentLocale, 'ov.detail.likes', {
    count: formatNumber(likes, currentLocale),
    unit: likes === 1 ? 'like' : 'likes'
  });
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isKnownEventType(type: unknown): type is EventType {
  return typeof type === 'string' && Object.prototype.hasOwnProperty.call(LABELS, type);
}

async function present(alert: AlertPayload): Promise<void> {
  if (!card) return;

  const safeType = isKnownEventType(alert.type) ? alert.type : 'event';
  const safeGiftUrl = isSafeImageUrl(alert.giftImageUrl) ? alert.giftImageUrl.trim() : '';
  const showGift = safeType === 'gift' && config.showGiftImage && Boolean(safeGiftUrl);

  card.className = `alert-card type-${safeType}${showGift ? '' : ' no-gift'}`;

  if (eventLabelEl) {
    eventLabelEl.textContent =
      safeType === 'event' ? t(currentLocale, 'ov.label.event') : LABELS[safeType];
  }

  const coinsVal = Math.max(0, Number(alert.coins) || 0);
  if (coinsEl) {
    coinsEl.textContent =
      coinsVal > 0
        ? `${formatNumber(coinsVal, currentLocale)} ${t(currentLocale, coinsVal === 1 ? 'common.coin' : 'common.coins')}`
        : '';
  }

  const someone = t(currentLocale, 'common.someone');
  const displayUser = String(alert.displayName || alert.username || someone).trim() || someone;
  if (usernameEl) {
    usernameEl.textContent = displayUser;
  }

  renderDetail(detailEl, alert);

  if (soundNameEl) {
    soundNameEl.textContent = alert.sound?.name
      ? t(currentLocale, 'ov.sound.label', { name: alert.sound.name })
      : t(currentLocale, 'ov.sound.none');
  }
  if (soundLineEl) {
    soundLineEl.style.visibility = alert.sound ? 'visible' : 'hidden';
  }

  if (avatarFallbackEl) {
    avatarFallbackEl.textContent = displayUser.charAt(0).toUpperCase() || 'T';
  }
  setImage(avatarEl, alert.avatarUrl || '', avatarFallbackEl);

  if (giftWrapEl) {
    giftWrapEl.hidden = !showGift;
  }
  if (showGift) {
    setImage(giftImageEl, safeGiftUrl, null);
  } else if (giftImageEl) {
    giftImageEl.hidden = true;
    giftImageEl.removeAttribute('src');
    giftImageEl.onload = null;
    giftImageEl.onerror = null;
  }

  const baseDuration = clampNumber(config.durationMs, 5000, 1500, 30_000);
  const duration =
    queue.length > 0 ? Math.min(baseDuration, queue.length > 2 ? 1400 : 2000) : baseDuration;
  document.documentElement.style.setProperty('--duration', `${duration}ms`);

  // Reinicia la animación de entrada y de progreso.
  card.classList.remove('show');
  void card.offsetWidth;
  card.classList.add('show');

  const master = clampNumber(config.masterVolume, 0.8, 0, 1.5);
  const soundVol = clampNumber(alert.sound?.volume, 1, 0, 1.5);
  const playback = alert.sound ? audio.play(alert.sound, master * soundVol) : Promise.resolve();
  const maxPlaybackWait = Math.max(duration + 5000, 15_000);

  await Promise.all([
    wait(duration),
    Promise.race([playback.catch(() => {}), wait(maxPlaybackWait)])
  ]);

  card.classList.remove('show');
  await wait(260);
}

async function drain(): Promise<void> {
  if (active) return;
  active = true;
  while (queue.length > 0) {
    const alert = queue.shift();
    if (!alert) break;
    try {
      await present(alert);
    } catch (error) {
      console.warn('[overlay] no se pudo mostrar el evento', error);
      await wait(400);
    }
  }
  active = false;
}

function enqueue(alert: AlertPayload | null | undefined): void {
  if (!alert || typeof alert !== 'object') return;
  if (queue.length > 5) {
    queue.splice(0, queue.length - 5);
  }
  queue.push(alert);
  void drain();
}

function handleWsMessage(payload: OverlayWsMessage): void {
  switch (payload.type) {
    case 'hello':
    case 'config':
      applyConfig(payload.config);
      break;
    case 'alert':
      enqueue(payload.alert);
      break;
    case 'tts:duck':
      if (payload.active) {
        audio.duck(payload.level);
      } else {
        audio.restore();
      }
      break;
    case 'status':
      if (payload.status?.state === 'connected') {
        const label = payload.status.username ? `LIVE · ${payload.status.username}` : 'LIVE';
        showStatus(label, 'is-live');
      } else if (payload.status?.state === 'error') {
        showStatus(payload.status.message || t(currentLocale, 'ov.status.connError'), 'is-error');
      }
      break;
    default:
      break;
  }
}

async function loadConfig(): Promise<boolean> {
  if (!token) {
    if (!isStudioMode && params.get('preview') !== '1') {
      showStatus(t(currentLocale, 'ov.status.missingToken'), 'is-error');
    }
    return false;
  }
  try {
    const response = await fetch(`/api/config?token=${encodeURIComponent(token)}`, {
      cache: 'no-store'
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = (await response.json()) as Partial<OverlayRuntimeConfig>;
    applyConfig(data);
    return true;
  } catch (error) {
    showStatus(t(currentLocale, 'ov.status.configError'), 'is-error');
    console.warn('[overlay] configuración', error);
    return false;
  }
}

function connect(): void {
  if (!token) return;
  if (reconnectTimer !== null) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (socket) {
    try {
      socket.close();
    } catch {
      // Ignorado
    }
    socket = null;
  }

  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(
    `${protocol}//${location.host}/ws?token=${encodeURIComponent(token)}&client=overlay`
  );
  socket = ws;

  ws.addEventListener('open', () => {
    if (socket !== ws) return;
    reconnectAttempt = 0;
    showStatus(t(currentLocale, 'ov.status.connected'), 'is-live');
  });

  ws.addEventListener('message', (event) => {
    if (socket !== ws) return;
    let payload: unknown;
    try {
      payload = JSON.parse(String(event.data));
    } catch {
      return;
    }
    if (!payload || typeof payload !== 'object' || !('type' in payload)) return;
    handleWsMessage(payload as OverlayWsMessage);
  });

  ws.addEventListener('close', () => {
    if (socket !== ws) return;
    if (audio.isDucked) {
      audio.restore();
    }
    showStatus(t(currentLocale, 'ov.status.reconnecting'), 'is-error');
    const delay =
      Math.min(15_000, 1000 * Math.pow(2, reconnectAttempt)) + Math.floor(Math.random() * 500);
    reconnectAttempt += 1;
    reconnectTimer = setTimeout(connect, delay);
  });

  ws.addEventListener('error', () => {
    if (socket !== ws) return;
    ws.close();
  });
}

async function tryUnlockAudio(): Promise<void> {
  try {
    const unlocked = await audio.unlock();
    if (unlocked) {
      document.removeEventListener('click', tryUnlockAudio);
      document.removeEventListener('pointerdown', tryUnlockAudio);
      document.removeEventListener('keydown', tryUnlockAudio);
    }
  } catch {
    // Reintentar en la próxima interacción
  }
}

document.addEventListener('click', tryUnlockAudio);
document.addEventListener('pointerdown', tryUnlockAudio);
document.addEventListener('keydown', tryUnlockAudio);

async function initConfigWithRetry(): Promise<void> {
  while (true) {
    const ready = await loadConfig();
    if (ready) {
      configRetryAttempt = 0;
      connect();
      return;
    }
    if (!token) return;
    const delay =
      Math.min(15_000, 1000 * Math.pow(2, configRetryAttempt)) + Math.floor(Math.random() * 500);
    configRetryAttempt += 1;
    await wait(delay);
  }
}

void (async () => {
  applyOverlayLocale(currentLocale);
  setupStudioMode();
  await audio.unlock().catch(() => {});
  void initConfigWithRetry();
  if (params.get('preview') === '1') {
    setTimeout(() => {
      enqueue(createSampleAlert(0));
    }, 600);
  }
})();
