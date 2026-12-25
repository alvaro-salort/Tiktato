// Frasco de Donaciones (Coin Jar 2D con Matter.js + Fusión Suika)
import { normalizeLanguagePreference, resolveLanguagePreference, t } from '../shared/i18n';
import type {} from '../shared/ipc';
import type {
  AppLocale,
  GiftCatalogItem,
  JarConfig,
  JarDonor,
  JarRecentGift,
  OverlayWsMessage,
  PublicJar
} from '../shared/types';
import { clampNumber, formatNumber, isSafeImageUrl } from '../shared/utils';
import {
  JAR_CONSTANTS,
  applyDonorGift,
  buildJarWallSpecs,
  buildRehydrationPlan,
  canBodiesMerge,
  computeMergeTarget,
  computeQueueDelayMs,
  computeRadius,
  computeRehydrationPosition,
  computeSpawnPosition,
  getRankLimit,
  makeGiftKey,
  mergeTopDonors,
  normalizeStudioBg,
  planGiftSpheres,
  type GiftPlanInput,
  type JarBodyMeta,
  type MergeCandidateBody,
  type RehydrationRecentGift,
  type Vec2
} from './jar-logic';

/* ───────── TIPADO ESTRICTO DE MATTER.JS GLOBAL ───────── */
interface MatterSpriteRender {
  texture?: string;
  xScale: number;
  yScale: number;
  xOffset: number;
  yOffset: number;
  textureLoaded?: boolean;
}

interface MatterBodyRender {
  visible?: boolean;
  fillStyle?: string;
  strokeStyle?: string;
  lineWidth?: number;
  sprite?: MatterSpriteRender;
}

interface MatterBody extends MergeCandidateBody {
  id: number;
  isStatic: boolean;
  isSleeping: boolean;
  angle: number;
  circleRadius: number;
  position: Vec2;
  velocity: Vec2;
  render: MatterBodyRender;
  jarMeta?: JarBodyMeta;
  _merged?: boolean;
  _removed?: boolean;
  _evicted?: boolean;
}

interface MatterWorld {
  bodies: MatterBody[];
}

interface MatterEngine {
  world: MatterWorld;
}

interface MatterRenderOptions {
  width: number;
  height: number;
  wireframes?: boolean;
  background?: string;
  showSleeping?: boolean;
  pixelRatio?: number;
}

interface MatterRender {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D | null;
  options: MatterRenderOptions;
  textures: Record<string, HTMLImageElement>;
}

interface MatterRunner {
  delta: number;
}

interface MatterCollisionPair {
  bodyA: MatterBody;
  bodyB: MatterBody;
}

interface MatterCollisionEvent {
  pairs: MatterCollisionPair[];
}

interface MatterApi {
  Engine: {
    create: (options?: Record<string, unknown>) => MatterEngine;
  };
  Render: {
    create: (options: {
      element: HTMLElement | null;
      engine: MatterEngine;
      options: MatterRenderOptions;
    }) => MatterRender;
    run: (render: MatterRender) => void;
    stop?: (render: MatterRender) => void;
    setSize?: (render: MatterRender, width: number, height: number) => void;
  };
  Runner: {
    create: (options?: { delta?: number }) => MatterRunner;
    run: (runner: MatterRunner, engine: MatterEngine) => void;
    stop: (runner: MatterRunner) => void;
  };
  Bodies: {
    rectangle: (
      x: number,
      y: number,
      width: number,
      height: number,
      options?: Record<string, unknown>
    ) => MatterBody;
    circle: (
      x: number,
      y: number,
      radius: number,
      options?: Record<string, unknown>
    ) => MatterBody;
  };
  Body: {
    setVelocity?: (body: MatterBody, velocity: Vec2) => void;
    translate?: (body: MatterBody, translation: Vec2) => void;
  };
  Composite: {
    add: (world: MatterWorld, body: MatterBody | MatterBody[]) => void;
    remove: (world: MatterWorld, body: MatterBody) => void;
    allBodies: (world: MatterWorld) => MatterBody[];
  };
  Events: {
    on: (
      target: MatterEngine | MatterRender,
      eventName: string,
      callback: (event?: MatterCollisionEvent) => void
    ) => void;
  };
  Sleeping?: {
    set?: (body: MatterBody, isSleeping: boolean) => void;
  };
}

declare global {
  interface Window {
    Matter?: MatterApi;
  }
}

/* ───────── TIPOS INTERNOS DEL FRASCO ───────── */
interface QueuedGiftItem extends GiftPlanInput {
  singleValue: number;
  originalSingleValue: number;
  isFirstOfCombo: boolean;
  comboIndex: number;
  totalCombo: number;
}

interface SpawnItemInput {
  giftKey?: string;
  giftId?: string;
  giftName?: string;
  giftPictureUrl?: string;
  singleValue?: number;
  value?: number;
}

interface SpawnOptions {
  mergeTier?: number;
  mergeCount?: number;
  radiusOverride?: number;
  spawnPos?: Vec2;
  velocity?: Vec2;
  mergeCooldownMs?: number;
  now?: number;
}

interface MergeEffect {
  x: number;
  y: number;
  startR: number;
  endR: number;
  createdAt: number;
  duration: number;
}

type TextureCallback = (img: HTMLImageElement | null, resolvedUrl: string) => void;

interface ImageCacheEntry {
  img: HTMLImageElement;
  loaded: boolean;
  callbacks: TextureCallback[];
}

interface CatalogEntryInput {
  id?: string | number;
  name?: string;
  nameEn?: string;
  namePt?: string;
  imageUrl?: string;
  giftPictureUrl?: string;
}

type IncomingJarConfig = Partial<PublicJar> & {
  gifts?: GiftCatalogItem[];
  giftCatalog?: GiftCatalogItem[];
  recentGifts?: RehydrationRecentGift[];
};

/* ───────── PARÁMETROS Y DOM ───────── */
const params = new URLSearchParams(location.search);
const token = params.get('token') || '';
const urlLang = params.get('lang');
let currentLocale: AppLocale = urlLang
  ? resolveLanguagePreference(normalizeLanguagePreference(urlLang))
  : 'es';
let demoStartedOnce = false;
const isTestMode =
  params.get('test') === '1' ||
  params.get('preview') === '1' ||
  location.pathname.includes('/test');
const isStudioMode = params.get('studio') === '1';
const initialBg = params.get('bg') || '';

const CHROMA_CLASSES = ['studio-bg-green', 'studio-bg-blue', 'studio-bg-magenta', 'studio-bg-dark'];
const DEFAULT_ROSE_URL =
  'https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/eba3a9bb85c33e017f3648eaf88d7189~tplv-obj.webp';

const canvasContainer = document.querySelector<HTMLElement>('#jarCanvasContainer');
const totalCoinsBox = document.querySelector<HTMLElement>('#jarTotalCoins');
const totalCoinsCount = document.querySelector<HTMLElement>('#totalCoinsCount');
const goalCoinsTarget = document.querySelector<HTMLElement>('#goalCoinsTarget');
const goalProgressBar = document.querySelector<HTMLElement>('#goalProgressBar');

const alertBubble = document.querySelector<HTMLElement>('#jarAlertBubble');
const alertAvatar = document.querySelector<HTMLImageElement>('#alertAvatar');
const alertAvatarFallback = document.querySelector<HTMLElement>('#alertAvatarFallback');
const alertUsername = document.querySelector<HTMLElement>('#alertUsername');
const alertGiftIcon = document.querySelector<HTMLImageElement>('#alertGiftIcon');
const alertGiftName = document.querySelector<HTMLElement>('#alertGiftName');
const alertRepeatCount = document.querySelector<HTMLElement>('#alertRepeatCount');
const alertCoinsValue = document.querySelector<HTMLElement>('#alertCoinsValue');

const leaderboardBox = document.querySelector<HTMLElement>('#jarLeaderboard');
const leaderboardMedal = document.querySelector<HTMLImageElement>('#leaderboardMedal');
const leaderboardRankText = document.querySelector<HTMLElement>('#leaderboardRankText');
const leaderboardAvatar = document.querySelector<HTMLImageElement>('#leaderboardAvatar');
const leaderboardAvatarFallback = document.querySelector<HTMLElement>('#leaderboardAvatarFallback');
const leaderboardUsername = document.querySelector<HTMLElement>('#leaderboardUsername');
const leaderboardCoins = document.querySelector<HTMLElement>('#leaderboardCoins');
const leaderboardProgressBar = document.querySelector<HTMLElement>('#leaderboardProgressBar');

const testHud = document.querySelector<HTMLElement>('#testHud');
const studioHud = document.querySelector<HTMLElement>('#studioHud');

/* ───────── ESTADO DE CONFIGURACIÓN Y HUD ───────── */
let currentConfig: JarConfig = {
  goalCoins: 1000,
  accent: '#e83e5f',
  giftType: 'allGifts',
  minimumValue: 1,
  selectedGifts: [],
  xOffset: 0,
  yOffset: 0,
  scale: 1.0,
  giftScale: 1.0,
  numberOfRanks: 'top5',
  displayRankBadges: true,
  displayLeaderboard: true,
  showTotalCoins: true,
  displayAlert: true,
  leaderboardDuration: 5,
  alertDuration: 5,
  autoOpenStudio: false
};

let currentCoinsTotal = 0;
let topDonorsList: JarDonor[] = [];
let currentLeaderboardIndex = 0;
let leaderboardTimer: ReturnType<typeof setInterval> | null = null;
let alertTimer: ReturnType<typeof setTimeout> | null = null;
let goalPulseTimer: ReturnType<typeof setTimeout> | null = null;
let hasCelebratedGoal = false;
let lastLeaderboardDuration: number | null = null;
let isInitialLoad = true;
let hasHydratedBodies = false;
let lastGeometryKey = '';

/* ───────── ESTADO DE FÍSICA Y TEXTURAS ───────── */
let engine: MatterEngine | null = null;
let render: MatterRender | null = null;
let runner: MatterRunner | null = null;
let containerBodies: MatterBody[] = [];
const dynamicBodies: MatterBody[] = [];
const mergeEffects: MergeEffect[] = [];
const imageCache = new Map<string, ImageCacheEntry>();
const failedTextureUrls = new Set<string>();
const giftCatalogMap = new Map<string, string>();
let fallbackRoseCanvas: HTMLCanvasElement | null = null;
let fallbackRoseDataUrl = '';
let lastContainerCenter: Vec2 = { x: 400, y: 400 };

/* ───────── ESTADO DE COLA, DEMO Y WEBSOCKET ───────── */
const giftQueue: QueuedGiftItem[] = [];
const processedEventKeys = new Set<string>();
let queueTimer: ReturnType<typeof setTimeout> | null = null;
let demoInterval: ReturnType<typeof setInterval> | null = null;
let demoPaused = !isTestMode;
let socket: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectAttempt = 0;

function getMatter(): MatterApi | null {
  return window.Matter ?? null;
}

function isHexAccent(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{3,8}$/i.test(value.trim());
}

function isBackgroundPaused(): boolean {
  return Boolean(document.hidden && !isStudioMode);
}

/* ───────── MODO TIKTOK LIVE STUDIO ───────── */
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

    const toggleTestBtn = target.closest<HTMLElement>('#btnStudioToggleTest');
    if (toggleTestBtn && testHud) {
      testHud.hidden = !testHud.hidden;
      toggleTestBtn.classList.toggle('is-active', !testHud.hidden);
      return;
    }

    if (target.closest('#btnStudioClose')) {
      closeStudioWindow();
    }
  });
}

/* ───────── CATÁLOGO Y TEXTURAS CON FALLBACK OFFLINE ───────── */
function registerGiftCatalogEntries(entries: readonly CatalogEntryInput[] | unknown): void {
  if (!Array.isArray(entries)) return;
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const rawUrl = entry.imageUrl || entry.giftPictureUrl || '';
    const url = isSafeImageUrl(rawUrl) ? String(rawUrl).trim() : '';
    if (!url) continue;
    if (entry.id !== undefined && entry.id !== null && String(entry.id).trim()) {
      giftCatalogMap.set(`id:${String(entry.id).trim().toLowerCase()}`, url);
    }
    if (entry.name && String(entry.name).trim()) {
      giftCatalogMap.set(`name:${String(entry.name).trim().toLowerCase()}`, url);
    }
    if (entry.nameEn && String(entry.nameEn).trim()) {
      giftCatalogMap.set(`name:${String(entry.nameEn).trim().toLowerCase()}`, url);
    }
    if (entry.namePt && String(entry.namePt).trim()) {
      giftCatalogMap.set(`name:${String(entry.namePt).trim().toLowerCase()}`, url);
    }
  }
}

function getRoseFallbackUrl(): string {
  return (
    giftCatalogMap.get('id:5655') ||
    giftCatalogMap.get('name:rosa') ||
    giftCatalogMap.get('name:rose') ||
    DEFAULT_ROSE_URL
  );
}

function resolveCatalogFallbackUrl(
  meta: { giftId?: string; giftName?: string } | null,
  failedUrl: string
): string {
  const candidates: string[] = [];
  if (meta?.giftId) {
    const byId = giftCatalogMap.get(`id:${String(meta.giftId).trim().toLowerCase()}`);
    if (byId) candidates.push(byId);
  }
  if (meta?.giftName) {
    const byName = giftCatalogMap.get(`name:${String(meta.giftName).trim().toLowerCase()}`);
    if (byName) candidates.push(byName);
  }
  const roseUrl = getRoseFallbackUrl();
  if (roseUrl) candidates.push(roseUrl);

  for (const url of candidates) {
    if (url && url !== failedUrl && !failedTextureUrls.has(url) && isSafeImageUrl(url)) {
      return url;
    }
  }
  return '';
}

function resolveGiftPictureUrl(giftId?: string, giftName?: string): string {
  return (
    (giftId ? giftCatalogMap.get(`id:${String(giftId).trim().toLowerCase()}`) : '') ||
    (giftName ? giftCatalogMap.get(`name:${String(giftName).trim().toLowerCase()}`) : '') ||
    getRoseFallbackUrl()
  );
}

function getFallbackRoseCanvas(): HTMLCanvasElement | null {
  if (fallbackRoseCanvas) return fallbackRoseCanvas;
  if (typeof document.createElement !== 'function') return null;

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const cctx = canvas.getContext('2d');
  if (!cctx) return null;

  const half = size / 2;
  cctx.font = '88px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
  cctx.textAlign = 'center';
  cctx.textBaseline = 'middle';
  cctx.fillText('🌹', half, half + 4);

  fallbackRoseCanvas = canvas;
  return fallbackRoseCanvas;
}

function getFallbackRoseDataUrl(): string {
  if (fallbackRoseDataUrl) return fallbackRoseDataUrl;
  const canvas = getFallbackRoseCanvas();
  if (!canvas) return '';
  try {
    fallbackRoseDataUrl = canvas.toDataURL('image/png');
  } catch {
    fallbackRoseDataUrl = '';
  }
  return fallbackRoseDataUrl;
}

function cleanupUnusedRenderTextures(): void {
  if (!render?.textures) return;
  const activeUrls = new Set<string>();
  for (const body of dynamicBodies) {
    const tex = body.render?.sprite?.texture;
    if (tex) activeUrls.add(tex);
  }
  for (const url of Object.keys(render.textures)) {
    if (!imageCache.has(url) && !activeUrls.has(url)) {
      delete render.textures[url];
    }
  }
}

function preloadTexture(
  url: string,
  callback: TextureCallback | null,
  fallbackMeta: { giftId?: string; giftName?: string } | null = null
): void {
  if (!isSafeImageUrl(url) || failedTextureUrls.has(url)) {
    const alt = resolveCatalogFallbackUrl(fallbackMeta, url);
    if (alt) {
      preloadTexture(alt, callback, null);
    } else {
      callback?.(null, '');
    }
    return;
  }

  const cached = imageCache.get(url);
  if (cached) {
    imageCache.delete(url);
    imageCache.set(url, cached);
    if (cached.loaded) {
      if (render?.textures) render.textures[url] = cached.img;
      callback?.(cached.img, url);
      return;
    }
    if (callback) {
      cached.callbacks.push(callback);
    }
    return;
  }

  while (imageCache.size >= JAR_CONSTANTS.MAX_IMAGE_CACHE) {
    const oldestUrl = imageCache.keys().next().value;
    if (oldestUrl === undefined) break;
    imageCache.delete(oldestUrl);
  }
  cleanupUnusedRenderTextures();

  const img = new Image();
  const entry: ImageCacheEntry = {
    img,
    loaded: false,
    callbacks: callback ? [callback] : []
  };
  imageCache.set(url, entry);

  const handleFailure = (): void => {
    entry.loaded = false;
    const pending = entry.callbacks.splice(0);
    imageCache.delete(url);
    failedTextureUrls.add(url);
    if (failedTextureUrls.size > JAR_CONSTANTS.MAX_FAILED_TEXTURES) {
      const oldest = failedTextureUrls.values().next().value;
      if (oldest !== undefined) failedTextureUrls.delete(oldest);
    }
    if (render?.textures) delete render.textures[url];

    const altUrl = resolveCatalogFallbackUrl(fallbackMeta, url);
    if (altUrl) {
      for (const cb of pending) {
        preloadTexture(altUrl, cb, null);
      }
      return;
    }
    for (const cb of pending) {
      cb(null, '');
    }
  };

  img.onload = () => {
    if (!(img.naturalWidth > 0 && img.naturalHeight > 0)) {
      handleFailure();
      return;
    }
    entry.loaded = true;
    if (render?.textures) render.textures[url] = img;
    const pending = entry.callbacks.splice(0);
    for (const cb of pending) {
      cb(img, url);
    }
  };
  img.onerror = handleFailure;
  img.src = url;
}

/* ───────── CONSTRUCCIÓN DE PAREDES Y FÍSICA 2D ───────── */
function createContainerBodies(width: number, height: number): MatterBody[] {
  const Matter = getMatter();
  if (!Matter) return [];
  const specs = buildJarWallSpecs(width, height, currentConfig);
  const wallOptions = {
    isStatic: true,
    render: { fillStyle: 'transparent', visible: false }
  };

  return specs.map((spec) =>
    Matter.Bodies.rectangle(spec.x, spec.y, spec.width, spec.height, {
      ...wallOptions,
      angle: spec.angle
    })
  );
}

function initPhysics(): void {
  const Matter = getMatter();
  if (!Matter) {
    console.error('[jar] Matter.js no está cargado');
    const err = document.createElement('div');
    err.className = 'jar-fatal-error';
    err.textContent = 'Error: Matter.js no cargó. Reinicia el frasco o comprueba la conexión.';
    document.body.appendChild(err);
    return;
  }

  engine = Matter.Engine.create({
    positionIterations: 12,
    velocityIterations: 10,
    constraintIterations: 4,
    enableSleeping: true
  });

  const width = window.innerWidth || 800;
  const height = window.innerHeight || 800;
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

  render = Matter.Render.create({
    element: canvasContainer,
    engine,
    options: {
      width,
      height,
      wireframes: false,
      background: 'transparent',
      showSleeping: false,
      pixelRatio
    }
  });

  runner = Matter.Runner.create({
    delta: 1000 / 60
  });

  lastContainerCenter = {
    x: width / 2 + (Number(currentConfig.xOffset) || 0),
    y: height / 2 + (Number(currentConfig.yOffset) || 0)
  };
  containerBodies = createContainerBodies(width, height);
  Matter.Composite.add(engine.world, containerBodies);

  // Fusión estilo Suika Game en contacto inicial y continuo tras expirar cooldown
  const handleCollisionPairs = (event?: MatterCollisionEvent): void => {
    const pairs = event?.pairs;
    if (!Array.isArray(pairs) || pairs.length === 0) return;
    const now = Date.now();
    const pendingMerges: [MatterBody, MatterBody][] = [];

    for (const pair of pairs) {
      const bodyA = pair?.bodyA;
      const bodyB = pair?.bodyB;
      if (!canBodiesMerge(bodyA, bodyB, currentConfig.scale, now)) continue;
      bodyA._merged = true;
      bodyB._merged = true;
      pendingMerges.push([bodyA, bodyB]);
    }

    for (const [bodyA, bodyB] of pendingMerges) {
      mergeBodies(bodyA, bodyB, now);
    }
  };

  Matter.Events.on(engine, 'collisionStart', handleCollisionPairs);
  Matter.Events.on(engine, 'collisionActive', handleCollisionPairs);

  // Precargar Rosa de respaldo y dibujar bordes nítidos, fallback rotado y destellos de fusión
  preloadTexture(getRoseFallbackUrl(), null, null);

  Matter.Events.on(render, 'afterRender', () => {
    if (!render?.context || !engine) return;
    const ctx = render.context;
    const bodies = Matter.Composite.allBodies(engine.world);

    for (const body of bodies) {
      if (body.isStatic || !body.circleRadius) continue;
      const R = body.circleRadius;
      const x = body.position.x;
      const y = body.position.y;

      const spriteTexture = body.render?.sprite?.texture;
      const texImg = spriteTexture ? render.textures?.[spriteTexture] : null;
      const isTextureLoaded = Boolean(
        spriteTexture &&
          (body.render?.sprite?.textureLoaded || imageCache.get(spriteTexture)?.loaded) &&
          texImg &&
          texImg.complete &&
          texImg.naturalWidth > 0 &&
          texImg.naturalHeight > 0
      );

      if (!isTextureLoaded) {
        if (body.render?.sprite) {
          delete body.render.sprite;
        }
        const roseUrl = getRoseFallbackUrl();
        const roseEntry = imageCache.get(roseUrl);
        const roseTex = render.textures?.[roseUrl] || (roseEntry?.loaded ? roseEntry.img : null);

        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(body.angle || 0);
        if (roseTex && roseTex.complete && roseTex.naturalWidth > 0 && roseTex.naturalHeight > 0) {
          ctx.drawImage(roseTex, -R * 1.25, -R * 1.25, R * 2.5, R * 2.5);
        } else {
          if (roseUrl && !roseEntry && !failedTextureUrls.has(roseUrl)) {
            preloadTexture(roseUrl, null, null);
          }
          const roseCanvas = getFallbackRoseCanvas();
          if (roseCanvas) {
            ctx.drawImage(roseCanvas, -R, -R, R * 2, R * 2);
          } else {
            ctx.beginPath();
            ctx.arc(0, 0, R, 0, Math.PI * 2);
            ctx.fillStyle = '#FF85A6';
            ctx.fill();
          }
        }
        ctx.restore();
      }
    }

    if (mergeEffects.length > 0) {
      const now = Date.now();
      ctx.save();
      for (let i = mergeEffects.length - 1; i >= 0; i -= 1) {
        const fx = mergeEffects[i];
        const progress = (now - fx.createdAt) / fx.duration;
        if (progress >= 1) {
          mergeEffects.splice(i, 1);
          continue;
        }
        const ease = 1 - Math.pow(1 - progress, 2);
        const alpha = Math.max(0, 1 - progress);
        const ringR = fx.startR + (fx.endR - fx.startR) * ease;

        ctx.beginPath();
        ctx.arc(fx.x, fx.y, ringR * 0.86, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 246, 214, ${(0.16 * alpha).toFixed(3)})`;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(fx.x, fx.y, ringR, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255, 255, 255, ${(0.48 * alpha).toFixed(3)})`;
        ctx.lineWidth = Math.max(1, 2.2 * alpha);
        ctx.stroke();
      }
      ctx.restore();
    }
  });

  Matter.Render.run(render);
  Matter.Runner.run(runner, engine);

  window.addEventListener('resize', handleResize);
  document.addEventListener('visibilitychange', () => {
    const M = getMatter();
    if (!M) return;
    if (isBackgroundPaused()) {
      if (runner) M.Runner.stop(runner);
      if (render) M.Render.stop?.(render);
    } else {
      if (render) M.Render.run(render);
      if (runner && engine) M.Runner.run(runner, engine);
    }
  });
}

function handleResize(): void {
  const Matter = getMatter();
  if (!Matter || !render || !engine) return;
  const width = window.innerWidth || 800;
  const height = window.innerHeight || 800;

  if (typeof Matter.Render.setSize === 'function') {
    Matter.Render.setSize(render, width, height);
  } else {
    render.canvas.width = width;
    render.canvas.height = height;
    render.options.width = width;
    render.options.height = height;
  }

  rebuildJarContainer();
}

function rebuildJarContainer(): void {
  const Matter = getMatter();
  if (!Matter || !engine) return;

  for (const body of containerBodies) {
    Matter.Composite.remove(engine.world, body);
  }

  const width = window.innerWidth || 800;
  const height = window.innerHeight || 800;
  containerBodies = createContainerBodies(width, height);
  Matter.Composite.add(engine.world, containerBodies);

  const nextCenter: Vec2 = {
    x: width / 2 + (Number(currentConfig.xOffset) || 0),
    y: height / 2 + (Number(currentConfig.yOffset) || 0)
  };
  const dx = nextCenter.x - lastContainerCenter.x;
  const dy = nextCenter.y - lastContainerCenter.y;
  lastContainerCenter = nextCenter;

  for (const activeBody of dynamicBodies) {
    if ((dx !== 0 || dy !== 0) && typeof Matter.Body?.translate === 'function') {
      Matter.Body.translate(activeBody, { x: dx, y: dy });
    }
    if (activeBody.isSleeping && Matter.Sleeping?.set) {
      Matter.Sleeping.set(activeBody, false);
    }
  }
}

/* ───────── SUIKA MERGE + SPAWN DE ESFERAS ───────── */
function wakeNearbyBodies(x: number, y: number, radius: number): void {
  const Matter = getMatter();
  if (!Matter?.Sleeping?.set) return;
  const reach = radius * 3.2;
  for (const activeBody of dynamicBodies) {
    if (!activeBody.isSleeping) continue;
    const dx = Math.abs(activeBody.position.x - x);
    const dy = activeBody.position.y - y;
    if (dx <= reach && dy <= radius * 1.5 && dy >= -reach) {
      Matter.Sleeping.set(activeBody, false);
    }
  }
}

function pushMergeEffect(x: number, y: number, radius: number, now = Date.now()): void {
  while (mergeEffects.length >= JAR_CONSTANTS.MAX_MERGE_EFFECTS) {
    mergeEffects.shift();
  }
  mergeEffects.push({
    x,
    y,
    startR: radius * 0.72,
    endR: radius * 1.48,
    createdAt: now,
    duration: JAR_CONSTANTS.MERGE_EFFECT_DURATION_MS
  });
}

function mergeBodies(bodyA: MatterBody, bodyB: MatterBody, now = Date.now()): MatterBody | null {
  const Matter = getMatter();
  if (!Matter || !engine || bodyA._removed || bodyB._removed) return null;

  bodyA._merged = true;
  bodyB._merged = true;
  bodyA._removed = true;
  bodyB._removed = true;

  const metaA = bodyA.jarMeta;
  const metaB = bodyB.jarMeta;
  if (!metaA || !metaB) return null;

  const width = window.innerWidth || 800;
  const height = window.innerHeight || 800;
  const target = computeMergeTarget(bodyA, bodyB, width, height, currentConfig);

  Matter.Composite.remove(engine.world, bodyA);
  Matter.Composite.remove(engine.world, bodyB);
  const idxA = dynamicBodies.indexOf(bodyA);
  if (idxA !== -1) dynamicBodies.splice(idxA, 1);
  const idxB = dynamicBodies.indexOf(bodyB);
  if (idxB !== -1) dynamicBodies.splice(idxB, 1);

  wakeNearbyBodies(target.x, target.y, target.radius);
  pushMergeEffect(target.x, target.y, target.radius, now);

  return spawnGift(
    {
      giftKey: metaA.giftKey,
      giftId: metaA.giftId,
      giftName: metaA.giftName,
      giftPictureUrl: metaA.textureUrl,
      singleValue: metaA.singleValue
    },
    {
      mergeTier: target.mergeTier,
      mergeCount: target.mergeCount,
      radiusOverride: target.radius,
      spawnPos: { x: target.x, y: target.y },
      velocity: { x: target.vx, y: target.vy },
      mergeCooldownMs: JAR_CONSTANTS.MERGE_COOLDOWN_MS,
      now
    }
  );
}

function spawnGift(item: SpawnItemInput, options: SpawnOptions = {}): MatterBody | null {
  const Matter = getMatter();
  if (!Matter || !engine) return null;

  const singleValue = Math.max(1, Number(item.singleValue || item.value || 1));
  const R =
    Number(options.radiusOverride) ||
    computeRadius(singleValue, currentConfig.scale, currentConfig.giftScale);
  const width = window.innerWidth || 800;
  const height = window.innerHeight || 800;
  const spawnPos = options.spawnPos || computeSpawnPosition(R, width, height, currentConfig);

  const rawUrl = item.giftPictureUrl || '';
  const textureUrl = isSafeImageUrl(rawUrl) ? rawUrl.trim() : '';
  const fallbackMeta = { giftId: item.giftId, giftName: item.giftName };
  if (textureUrl && (item.giftId || item.giftName)) {
    registerGiftCatalogEntries([{ id: item.giftId, name: item.giftName, imageUrl: textureUrl }]);
  }

  const bodyRender: MatterBodyRender = {
    fillStyle: 'transparent'
  };

  const cached = textureUrl ? imageCache.get(textureUrl) : null;
  if (cached?.loaded && cached.img.naturalWidth > 0 && cached.img.naturalHeight > 0) {
    const naturalW = cached.img.naturalWidth;
    const naturalH = cached.img.naturalHeight;
    if (render?.textures) render.textures[textureUrl] = cached.img;
    bodyRender.sprite = {
      texture: textureUrl,
      xScale: (R * 2.5) / naturalW,
      yScale: (R * 2.5) / naturalH,
      xOffset: 0.5,
      yOffset: 0.5,
      textureLoaded: true
    };
  }

  const body = Matter.Bodies.circle(spawnPos.x, spawnPos.y, R, {
    restitution: 0.2,
    friction: 0.2,
    frictionStatic: 1.0,
    density: 0.0015,
    sleepThreshold: 45,
    render: bodyRender
  });

  const now = options.now ?? Date.now();
  body._merged = false;
  body._removed = false;
  body.jarMeta = {
    giftKey: item.giftKey || makeGiftKey(item, singleValue),
    mergeTier: Number(options.mergeTier) || 0,
    mergeCount: Number(options.mergeCount) || 1,
    singleValue,
    textureUrl,
    mergeReadyAt: now + (options.mergeCooldownMs ?? JAR_CONSTANTS.MERGE_COOLDOWN_MS),
    giftId: item.giftId,
    giftName: item.giftName
  };

  if (options.velocity && Matter.Body?.setVelocity) {
    Matter.Body.setVelocity(body, options.velocity);
  }

  Matter.Composite.add(engine.world, body);
  dynamicBodies.push(body);

  if (textureUrl && (!cached || !cached.loaded)) {
    preloadTexture(
      textureUrl,
      (img, resolvedUrl) => {
        if (body._removed || body._evicted || !dynamicBodies.includes(body) || !body.render) {
          return;
        }
        if (!img || !(img.naturalWidth > 0 && img.naturalHeight > 0)) {
          delete body.render.sprite;
          return;
        }
        const finalUrl = resolvedUrl || textureUrl;
        if (render?.textures) render.textures[finalUrl] = img;
        body.render.sprite = {
          texture: finalUrl,
          xScale: (R * 2.5) / img.naturalWidth,
          yScale: (R * 2.5) / img.naturalHeight,
          xOffset: 0.5,
          yOffset: 0.5,
          textureLoaded: true
        };
      },
      fallbackMeta
    );
  }

  let evicted = false;
  while (dynamicBodies.length > JAR_CONSTANTS.MAX_BODIES) {
    const oldestBody = dynamicBodies.shift();
    if (oldestBody) {
      oldestBody._removed = true;
      oldestBody._evicted = true;
      Matter.Composite.remove(engine.world, oldestBody);
      evicted = true;
    }
  }

  if (evicted) {
    cleanupUnusedRenderTextures();
    if (Matter.Sleeping?.set) {
      for (const activeBody of dynamicBodies) {
        if (activeBody.isSleeping) {
          Matter.Sleeping.set(activeBody, false);
        }
      }
    }
  }

  return body;
}

/* ───────── COLA ADAPTATIVA DE REGALOS ───────── */
function creditGiftDirect(data: GiftPlanInput, totalCoins: number): void {
  currentCoinsTotal += totalCoins;
  updateTotalCoinsHud();
  updateLeaderboardWithGift(
    data.username || '',
    data.displayName || '',
    data.profilePictureUrl || '',
    totalCoins
  );
}

function enqueueGift(data: GiftPlanInput | null | undefined): void {
  if (!data || typeof data !== 'object') return;
  const availableSlots = Math.max(0, JAR_CONSTANTS.MAX_QUEUE_LENGTH - giftQueue.length);
  const plan = planGiftSpheres(data, availableSlots);

  if (isBackgroundPaused()) {
    creditGiftDirect(data, plan.totalCoins);
    return;
  }

  if (plan.creditDirectly) {
    creditGiftDirect(data, plan.totalCoins);
    showAlert({ ...data, singleValue: plan.singleValue, repeatCount: plan.repeatCount });
    return;
  }

  for (const sphere of plan.spheres) {
    giftQueue.push({
      ...data,
      ...sphere
    });
  }
}

function processQueueTick(): void {
  if (isBackgroundPaused() || giftQueue.length === 0) return;
  const item = giftQueue.shift();
  if (!item) return;

  const value = item.singleValue || 1;

  // 1. Sumar monedas y actualizar HUD
  currentCoinsTotal += value;
  updateTotalCoinsHud();

  // 2. Materializar esfera física
  spawnGift(item);

  // 3. Actualizar Leaderboard
  updateLeaderboardWithGift(
    item.username || '',
    item.displayName || '',
    item.profilePictureUrl || '',
    value
  );

  // 4. Mostrar burbuja de alerta en el primer impacto del combo
  if (item.isFirstOfCombo) {
    showAlert({ ...item, singleValue: item.originalSingleValue || value });
  }
}

function applyJarLocale(locale: AppLocale): void {
  currentLocale = locale;
  document.documentElement.lang = locale;

  const actionEl = document.querySelector<HTMLElement>('.alert-action');
  if (actionEl) actionEl.textContent = t(locale, 'ov.jar.donated');

  const rankImg = document.querySelector<HTMLImageElement>('#leaderboardMedal');
  if (rankImg) rankImg.alt = t(locale, 'ov.jar.rankAlt');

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
  const toggleTestBtn = document.querySelector<HTMLElement>('#btnStudioToggleTest');
  if (toggleTestBtn) {
    toggleTestBtn.textContent = t(locale, 'ov.hud.tests');
    toggleTestBtn.title = t(locale, 'ov.hud.testsTitle');
  }
  const closeBtn = document.querySelector<HTMLElement>('#btnStudioClose');
  if (closeBtn) {
    closeBtn.textContent = t(locale, 'ov.hud.close');
    closeBtn.title = t(locale, 'ov.hud.closeTitle');
  }

  const testBadge = document.querySelector<HTMLElement>('.test-hud-badge');
  if (testBadge) testBadge.textContent = t(locale, 'ov.jar.testBadge');
  const setText = (sel: string, key: Parameters<typeof t>[1]) => {
    const el = document.querySelector<HTMLElement>(sel);
    if (el) el.textContent = t(locale, key);
  };
  setText('#btnTestRose', 'ov.jar.testRose');
  setText('#btnTestCombo', 'ov.jar.testCombo');
  setText('#btnTestGalaxy', 'ov.jar.testGalaxy');
  setText('#btnTestUniverse', 'ov.jar.testUniverse');
  setText('#btnTestReset', 'ov.jar.reset');

  const btnToggleDemo = document.querySelector<HTMLButtonElement>('#btnTestToggleDemo');
  if (btnToggleDemo) {
    btnToggleDemo.textContent = demoPaused
      ? t(locale, demoStartedOnce ? 'ov.jar.resumeDemo' : 'ov.jar.startDemo')
      : t(locale, 'ov.jar.pauseDemo');
  }

  updateTotalCoinsHud();
  renderCurrentLeaderboardItem();
}

/* ───────── HUD: TOTAL COINS Y META ───────── */
function updateTotalCoinsHud(): void {
  const goal = Math.max(1, Number(currentConfig.goalCoins) || 1000);
  if (totalCoinsCount) {
    totalCoinsCount.textContent = formatNumber(currentCoinsTotal, currentLocale);
  }
  if (goalCoinsTarget) {
    goalCoinsTarget.textContent = formatNumber(goal, currentLocale);
  }
  const ratio = Math.max(0, Math.min(1, currentCoinsTotal / goal));
  if (goalProgressBar) {
    goalProgressBar.style.transform = `scaleX(${ratio.toFixed(4)})`;
  }

  const goalReached = currentCoinsTotal >= goal;
  if (totalCoinsBox) {
    totalCoinsBox.hidden = currentConfig.showTotalCoins === false;
    totalCoinsBox.classList.toggle('is-goal-reached', goalReached);
    if (goalReached && !hasCelebratedGoal && !isInitialLoad) {
      hasCelebratedGoal = true;
      totalCoinsBox.classList.add('is-goal-just-reached');
      if (goalPulseTimer !== null) clearTimeout(goalPulseTimer);
      goalPulseTimer = setTimeout(() => {
        totalCoinsBox.classList.remove('is-goal-just-reached');
      }, 720);
    } else if (!goalReached) {
      hasCelebratedGoal = false;
    }
  }
}

/* ───────── HUD: LEADERBOARD ROTATIVO ───────── */
function getVisibleDonors(): JarDonor[] {
  return topDonorsList.slice(0, getRankLimit(currentConfig.numberOfRanks));
}

function updateLeaderboardWithGift(
  username: string,
  displayName: string,
  avatarUrl: string,
  coins: number
): void {
  if (!username) return;
  topDonorsList = applyDonorGift(topDonorsList, { username, displayName, avatarUrl, coins });
  renderCurrentLeaderboardItem();
}

function renderCurrentLeaderboardItem(): void {
  if (!leaderboardBox) return;
  if (currentConfig.displayLeaderboard === false) {
    leaderboardBox.hidden = true;
    return;
  }
  leaderboardBox.hidden = false;

  const visibleDonors = getVisibleDonors();
  if (visibleDonors.length === 0) {
    if (leaderboardUsername) leaderboardUsername.textContent = t(currentLocale, 'ov.jar.waiting');
    if (leaderboardCoins) leaderboardCoins.textContent = '0';
    if (leaderboardAvatar) {
      leaderboardAvatar.onerror = null;
      leaderboardAvatar.src = '/assets/coin-icon.svg';
      leaderboardAvatar.hidden = false;
    }
    if (leaderboardAvatarFallback) leaderboardAvatarFallback.hidden = true;
    if (leaderboardMedal) {
      leaderboardMedal.src = '/assets/first.svg';
      leaderboardMedal.hidden = false;
    }
    if (leaderboardRankText) leaderboardRankText.hidden = true;
    if (leaderboardProgressBar) leaderboardProgressBar.style.transform = 'scaleX(0)';
    return;
  }

  if (currentLeaderboardIndex >= visibleDonors.length) {
    currentLeaderboardIndex = 0;
  }

  const donor = visibleDonors[currentLeaderboardIndex];
  const rank = currentLeaderboardIndex + 1;

  if (leaderboardUsername) leaderboardUsername.textContent = donor.displayName || donor.username;
  if (leaderboardCoins) leaderboardCoins.textContent = formatNumber(donor.totalCoins, currentLocale);

  const safeAvatar = isSafeImageUrl(donor.avatarUrl) ? donor.avatarUrl.trim() : '';
  const initialChar = (donor.displayName || donor.username || 'A').trim().charAt(0).toUpperCase() || 'A';

  if (leaderboardAvatar && leaderboardAvatarFallback) {
    leaderboardAvatarFallback.textContent = initialChar;
    if (safeAvatar) {
      leaderboardAvatar.onerror = () => {
        leaderboardAvatar.hidden = true;
        leaderboardAvatarFallback.hidden = false;
      };
      leaderboardAvatar.src = safeAvatar;
      leaderboardAvatar.hidden = false;
      leaderboardAvatarFallback.hidden = true;
    } else {
      leaderboardAvatar.onerror = null;
      leaderboardAvatar.hidden = true;
      leaderboardAvatarFallback.hidden = false;
    }
  }

  if (leaderboardMedal && leaderboardRankText) {
    if (currentConfig.displayRankBadges !== false && rank >= 1 && rank <= 3) {
      leaderboardMedal.src =
        rank === 1 ? '/assets/first.svg' : rank === 2 ? '/assets/second.svg' : '/assets/third.svg';
      leaderboardMedal.hidden = false;
      leaderboardRankText.hidden = true;
    } else {
      leaderboardMedal.hidden = true;
      leaderboardRankText.hidden = false;
      leaderboardRankText.textContent = `${rank}.`;
    }
  }
}

function startLeaderboardCarousel(): void {
  if (leaderboardTimer !== null) clearInterval(leaderboardTimer);
  const duration = Math.max(2, Number(currentConfig.leaderboardDuration) || 5);
  lastLeaderboardDuration = duration;

  let remaining = duration * 1000;
  const step = 100;

  leaderboardTimer = setInterval(() => {
    if (isBackgroundPaused()) return;
    const visibleDonors = getVisibleDonors();
    if (visibleDonors.length <= 1) {
      if (leaderboardProgressBar) {
        leaderboardProgressBar.style.transform =
          visibleDonors.length === 1 ? 'scaleX(1)' : 'scaleX(0)';
      }
      return;
    }

    remaining -= step;
    const ratio = Math.max(0, Math.min(1, remaining / (duration * 1000)));
    if (leaderboardProgressBar) {
      leaderboardProgressBar.style.transform = `scaleX(${ratio.toFixed(4)})`;
    }

    if (remaining <= 0) {
      remaining = duration * 1000;
      currentLeaderboardIndex = (currentLeaderboardIndex + 1) % visibleDonors.length;
      renderCurrentLeaderboardItem();
    }
  }, step);
}

/* ───────── HUD: ALERTA EMERGENTE (BOCADILLO CÓMIC) ───────── */
function showAlert(item: GiftPlanInput & { singleValue?: number }): void {
  if (!alertBubble || currentConfig.displayAlert === false) return;
  if (alertTimer !== null) clearTimeout(alertTimer);

  const displayRepeat = Math.max(1, Math.round(Number(item.comboTotal || item.repeatCount || 1)));
  const someone = t(currentLocale, 'common.someone');
  const userLabel = String(item.displayName || item.username || someone).trim() || someone;
  if (alertUsername) alertUsername.textContent = userLabel;
  if (alertGiftName) alertGiftName.textContent = item.giftName || t(currentLocale, 'common.giftCap');
  if (alertRepeatCount) alertRepeatCount.textContent = `x${formatNumber(displayRepeat, currentLocale)}`;

  const totalValue = Math.max(1, Number(item.singleValue || 1)) * displayRepeat;
  const coinWord = t(currentLocale, totalValue === 1 ? 'common.coin' : 'common.coins');
  if (alertCoinsValue) {
    alertCoinsValue.textContent = `(${formatNumber(totalValue, currentLocale)} ${coinWord})`;
  }

  if (alertGiftIcon) {
    const safeGiftUrl = isSafeImageUrl(item.giftPictureUrl)
      ? String(item.giftPictureUrl).trim()
      : '';
    const roseFallback = getRoseFallbackUrl();
    const applyOfflineRose = (): void => {
      alertGiftIcon.onerror = null;
      const dataUrl = getFallbackRoseDataUrl();
      if (dataUrl) {
        alertGiftIcon.src = dataUrl;
      } else {
        alertGiftIcon.hidden = true;
      }
    };

    if (safeGiftUrl) {
      alertGiftIcon.onerror = () => {
        if (alertGiftIcon.src !== roseFallback && !failedTextureUrls.has(roseFallback)) {
          alertGiftIcon.onerror = applyOfflineRose;
          alertGiftIcon.src = roseFallback;
        } else {
          applyOfflineRose();
        }
      };
      alertGiftIcon.src = safeGiftUrl;
      alertGiftIcon.hidden = false;
    } else if (!failedTextureUrls.has(roseFallback)) {
      alertGiftIcon.onerror = applyOfflineRose;
      alertGiftIcon.src = roseFallback;
      alertGiftIcon.hidden = false;
    } else {
      applyOfflineRose();
      alertGiftIcon.hidden = !getFallbackRoseDataUrl();
    }
  }

  if (alertAvatar && alertAvatarFallback) {
    const safeProfileUrl = isSafeImageUrl(item.profilePictureUrl)
      ? String(item.profilePictureUrl).trim()
      : '';
    alertAvatarFallback.textContent = userLabel.charAt(0).toUpperCase() || 'T';
    if (safeProfileUrl) {
      alertAvatar.onerror = () => {
        alertAvatar.hidden = true;
        alertAvatarFallback.hidden = false;
      };
      alertAvatar.src = safeProfileUrl;
      alertAvatar.hidden = false;
      alertAvatarFallback.hidden = true;
    } else {
      alertAvatar.onerror = null;
      alertAvatar.hidden = true;
      alertAvatarFallback.hidden = false;
    }
  }

  alertBubble.classList.add('is-visible');

  const duration = Math.max(2, Number(currentConfig.alertDuration) || 5) * 1000;
  alertTimer = setTimeout(() => {
    alertBubble.classList.remove('is-visible');
  }, duration);
}

/* ───────── VACIAR FRASCO ───────── */
function resetJar(): void {
  const Matter = getMatter();
  giftQueue.length = 0;
  for (const body of dynamicBodies) {
    body._evicted = true;
  }
  dynamicBodies.length = 0;
  mergeEffects.length = 0;
  cleanupUnusedRenderTextures();

  if (Matter && engine) {
    const bodies = Matter.Composite.allBodies(engine.world);
    for (const body of bodies) {
      if (!body.isStatic) {
        body._removed = true;
        Matter.Composite.remove(engine.world, body);
      }
    }
  }

  currentCoinsTotal = 0;
  topDonorsList = [];
  currentLeaderboardIndex = 0;
  hasCelebratedGoal = false;
  totalCoinsBox?.classList.remove('is-goal-reached', 'is-goal-just-reached');

  updateTotalCoinsHud();
  renderCurrentLeaderboardItem();

  if (alertBubble) {
    alertBubble.classList.remove('is-visible');
    if (alertTimer !== null) clearTimeout(alertTimer);
  }
}

/* ───────── REHIDRATACIÓN AL RECARGAR OBS ───────── */
function rehydrateJarBodies(recentGifts?: readonly RehydrationRecentGift[]): void {
  if (!engine || dynamicBodies.length > 0) return;
  const plan = buildRehydrationPlan(currentCoinsTotal, recentGifts, resolveGiftPictureUrl);
  if (plan.length === 0) return;

  const width = window.innerWidth || 800;
  const height = window.innerHeight || 800;
  const now = Date.now();

  for (let i = 0; i < plan.length; i += 1) {
    const item = plan[i];
    const R = computeRadius(item.singleValue, currentConfig.scale, currentConfig.giftScale);
    const spawnPos = computeRehydrationPosition(i, R, width, height, currentConfig);

    spawnGift(item, {
      spawnPos,
      mergeCooldownMs: 800,
      now
    });
  }
}

/* ───────── APLICAR CONFIGURACIÓN ───────── */
function applyConfig(
  cfg: IncomingJarConfig | null | undefined,
  { isReconnect = false }: { isReconnect?: boolean } = {}
): void {
  if (!cfg || typeof cfg !== 'object') return;

  if (Array.isArray(cfg.giftCatalog)) {
    registerGiftCatalogEntries(cfg.giftCatalog);
  }
  if (Array.isArray(cfg.gifts)) {
    registerGiftCatalogEntries(cfg.gifts);
  }

  const nextScale = clampNumber(cfg.scale, currentConfig.scale, 0.1, 3.0);
  const nextGiftScale = clampNumber(cfg.giftScale, currentConfig.giftScale, 0.1, 3.0);
  const nextXOffset =
    cfg.xOffset !== undefined && Number.isFinite(Number(cfg.xOffset))
      ? Number(cfg.xOffset)
      : currentConfig.xOffset;
  const nextYOffset =
    cfg.yOffset !== undefined && Number.isFinite(Number(cfg.yOffset))
      ? Number(cfg.yOffset)
      : currentConfig.yOffset;

  const newGeomKey = `${nextScale}|${nextXOffset}|${nextYOffset}`;
  const geomChanged = newGeomKey !== lastGeometryKey;
  lastGeometryKey = newGeomKey;

  currentConfig = {
    goalCoins: clampNumber(cfg.goalCoins, currentConfig.goalCoins, 1, 100_000_000),
    accent: isHexAccent(cfg.accent) ? cfg.accent.trim() : currentConfig.accent,
    giftType: cfg.giftType || currentConfig.giftType,
    minimumValue: clampNumber(cfg.minimumValue, currentConfig.minimumValue, 1, 100_000_000),
    selectedGifts: Array.isArray(cfg.selectedGifts)
      ? cfg.selectedGifts
      : currentConfig.selectedGifts,
    xOffset: nextXOffset,
    yOffset: nextYOffset,
    scale: nextScale,
    giftScale: nextGiftScale,
    numberOfRanks: cfg.numberOfRanks || currentConfig.numberOfRanks,
    displayRankBadges:
      typeof cfg.displayRankBadges === 'boolean'
        ? cfg.displayRankBadges
        : currentConfig.displayRankBadges,
    displayLeaderboard:
      typeof cfg.displayLeaderboard === 'boolean'
        ? cfg.displayLeaderboard
        : currentConfig.displayLeaderboard,
    showTotalCoins:
      typeof cfg.showTotalCoins === 'boolean' ? cfg.showTotalCoins : currentConfig.showTotalCoins,
    displayAlert:
      typeof cfg.displayAlert === 'boolean' ? cfg.displayAlert : currentConfig.displayAlert,
    leaderboardDuration: clampNumber(cfg.leaderboardDuration, currentConfig.leaderboardDuration, 2, 60),
    alertDuration: clampNumber(cfg.alertDuration, currentConfig.alertDuration, 1, 60),
    autoOpenStudio:
      typeof cfg.autoOpenStudio === 'boolean' ? cfg.autoOpenStudio : currentConfig.autoOpenStudio
  };

  document.documentElement.style.setProperty('--accent', currentConfig.accent);
  document.documentElement.style.setProperty('--x-offset', `${currentConfig.xOffset}px`);
  document.documentElement.style.setProperty('--y-offset', `${currentConfig.yOffset}px`);
  document.documentElement.style.setProperty('--scale', `${currentConfig.scale}`);

  const shouldHydrate =
    isInitialLoad &&
    !hasHydratedBodies &&
    dynamicBodies.length === 0 &&
    Number(cfg.currentCoins || currentCoinsTotal) > 0;

  if (isInitialLoad) {
    if (cfg.currentCoins !== undefined) {
      currentCoinsTotal = Math.max(0, Number(cfg.currentCoins) || 0);
      hasCelebratedGoal = currentCoinsTotal >= currentConfig.goalCoins;
    }
    if (Array.isArray(cfg.topDonors)) {
      topDonorsList = mergeTopDonors([], cfg.topDonors);
    }
    hasHydratedBodies = true;
    isInitialLoad = false;
  } else if (isReconnect) {
    if (cfg.currentCoins !== undefined) {
      currentCoinsTotal = Math.max(currentCoinsTotal, Math.max(0, Number(cfg.currentCoins) || 0));
    }
    if (Array.isArray(cfg.topDonors)) {
      topDonorsList = mergeTopDonors(topDonorsList, cfg.topDonors);
    }
  }

  if (geomChanged) {
    rebuildJarContainer();
  }
  if (shouldHydrate && currentCoinsTotal > 0) {
    rehydrateJarBodies(cfg.recentGifts);
  }

  updateTotalCoinsHud();
  renderCurrentLeaderboardItem();

  const nextDuration = Math.max(2, Number(currentConfig.leaderboardDuration) || 5);
  if (leaderboardTimer === null || nextDuration !== lastLeaderboardDuration) {
    startLeaderboardCarousel();
  }
}

/* ───────── WEBSOCKET Y API REST ───────── */
async function loadGiftCatalog(): Promise<void> {
  if (!token) return;
  try {
    const res = await fetch(`/api/gifts?token=${encodeURIComponent(token)}`, { cache: 'no-store' });
    if (res.ok) {
      const data: unknown = await res.json();
      if (Array.isArray(data)) {
        registerGiftCatalogEntries(data);
      } else if (data && typeof data === 'object' && 'gifts' in data) {
        registerGiftCatalogEntries((data as { gifts?: unknown }).gifts);
      }
    }
  } catch {
    // Endpoint opcional: ignorar si no está disponible
  }
}

async function loadState(): Promise<void> {
  if (!token) return;
  try {
    const res = await fetch(`/api/jar?token=${encodeURIComponent(token)}`, { cache: 'no-store' });
    if (res.ok) {
      const data = (await res.json()) as IncomingJarConfig;
      applyConfig(data);
    }
  } catch (err) {
    console.warn('[jar] no se pudo cargar estado:', err);
  }
}

function handleJarMessage(payload: OverlayWsMessage | Record<string, unknown>): void {
  const type = String(payload.type || '');

  if (type === 'hello') {
    const msg = payload as Extract<OverlayWsMessage, { type: 'hello' }>;
    const lang = msg.config?.language;
    if (lang === 'es' || lang === 'en' || lang === 'pt') {
      applyJarLocale(lang);
    }
    if (Array.isArray(msg.gifts)) registerGiftCatalogEntries(msg.gifts);
    applyConfig(msg.jar, { isReconnect: !isInitialLoad });
    return;
  }

  if (type === 'config') {
    const msg = payload as Extract<OverlayWsMessage, { type: 'config' }>;
    const lang = msg.config?.language;
    if (lang === 'es' || lang === 'en' || lang === 'pt') {
      applyJarLocale(lang);
    }
    return;
  }

  if (type === 'gifts') {
    const rawGifts = (payload as { gifts?: unknown }).gifts;
    registerGiftCatalogEntries(rawGifts);
    return;
  }

  if (type === 'jar') {
    const msg = payload as Extract<OverlayWsMessage, { type: 'jar' }>;
    applyConfig(msg.jar);
    return;
  }

  if (type === 'coin-jar:gift' || type === 'jar:gift') {
    const gift = payload as GiftPlanInput;
    if (gift.id) {
      if (processedEventKeys.has(gift.id)) return;
      processedEventKeys.add(gift.id);
      if (processedEventKeys.size > JAR_CONSTANTS.MAX_PROCESSED_EVENTS) {
        const oldest = processedEventKeys.values().next().value;
        if (oldest !== undefined) processedEventKeys.delete(oldest);
      }
    }
    enqueueGift(gift);
    return;
  }

  if (type === 'coin-jar:reset' || type === 'jar:reset') {
    resetJar();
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
    `${protocol}//${location.host}/ws?token=${encodeURIComponent(token)}&client=jar`
  );
  socket = ws;

  ws.addEventListener('open', () => {
    if (socket !== ws) return;
    reconnectAttempt = 0;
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
    handleJarMessage(payload as OverlayWsMessage);
  });

  ws.addEventListener('close', () => {
    if (socket !== ws) return;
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

/* ───────── MODO DE PRUEBA / DEMO ───────── */
function setupTestMode(): void {
  if (testHud) {
    testHud.hidden = !isTestMode;
  }

  document.querySelector('#btnTestRose')?.addEventListener('click', () => {
    const giftName = t(currentLocale, 'ov.jar.sampleRose');
    enqueueGift({
      giftId: '5655',
      value: 1,
      giftName,
      giftPictureUrl: resolveGiftPictureUrl('5655', giftName),
      repeatCount: 1,
      username: 'ViewerDemo',
      displayName: currentLocale === 'en' ? 'Test Viewer' : currentLocale === 'pt' ? 'Viewer de Teste' : 'Viewer de Prueba',
      profilePictureUrl: ''
    });
  });

  document.querySelector('#btnTestCombo')?.addEventListener('click', () => {
    const giftName = t(currentLocale, 'ov.jar.sampleRose');
    enqueueGift({
      giftId: '5655',
      value: 1,
      giftName,
      giftPictureUrl: resolveGiftPictureUrl('5655', giftName),
      repeatCount: 10,
      username: 'ComboMaster',
      displayName: 'Combo Master 🔥',
      profilePictureUrl: ''
    });
  });

  document.querySelector('#btnTestGalaxy')?.addEventListener('click', () => {
    const giftName = t(currentLocale, 'ov.jar.sampleGalaxy');
    enqueueGift({
      giftId: '11046',
      value: 1000,
      giftName,
      giftPictureUrl: resolveGiftPictureUrl('11046', giftName),
      repeatCount: 1,
      username: 'GalacticWhale',
      displayName: 'Galactic Whale 🌌',
      profilePictureUrl: ''
    });
  });

  document.querySelector('#btnTestUniverse')?.addEventListener('click', () => {
    enqueueGift({
      giftId: '44999_universe',
      value: 44999,
      giftName: 'TikTok Universe',
      giftPictureUrl: resolveGiftPictureUrl('44999_universe', 'TikTok Universe'),
      repeatCount: 1,
      username: 'SuperVIP',
      displayName: 'Super VIP 👑',
      profilePictureUrl: ''
    });
  });

  const btnToggleDemo = document.querySelector<HTMLButtonElement>('#btnTestToggleDemo');
  if (btnToggleDemo) {
    btnToggleDemo.textContent = demoPaused
      ? t(currentLocale, 'ov.jar.startDemo')
      : t(currentLocale, 'ov.jar.pauseDemo');
    btnToggleDemo.addEventListener('click', () => {
      demoStartedOnce = true;
      demoPaused = !demoPaused;
      btnToggleDemo.textContent = demoPaused
        ? t(currentLocale, 'ov.jar.resumeDemo')
        : t(currentLocale, 'ov.jar.pauseDemo');
    });
  }

  document.querySelector('#btnTestReset')?.addEventListener('click', () => {
    resetJar();
  });

  const sampleGifts = () => [
    { giftId: '5655', value: 1, giftName: t(currentLocale, 'ov.jar.sampleRose'), repeatCount: 1, username: 'RosaFan' },
    { giftId: '5655', value: 1, giftName: t(currentLocale, 'ov.jar.sampleRose'), repeatCount: 5, username: 'ComboFan' },
    { giftId: '5487', value: 5, giftName: t(currentLocale, 'ov.jar.sampleFingerHeart'), repeatCount: 1, username: 'HeartFan' },
    { giftId: '6104', value: 99, giftName: t(currentLocale, 'ov.jar.sampleCap'), repeatCount: 1, username: 'ModGamer' },
    { giftId: '7168', value: 500, giftName: t(currentLocale, 'ov.jar.sampleMoneyGun'), repeatCount: 1, username: 'TopDonor' },
    { giftId: '11046', value: 1000, giftName: t(currentLocale, 'ov.jar.sampleGalaxy'), repeatCount: 1, username: 'ElenaLive' }
  ];

  if (isTestMode || isStudioMode) {
    if (demoInterval !== null) clearInterval(demoInterval);
    demoInterval = setInterval(() => {
      if (demoPaused || isBackgroundPaused()) return;
      const items = sampleGifts();
      const randomItem = items[Math.floor(Math.random() * items.length)];
      enqueueGift({
        ...randomItem,
        giftPictureUrl: resolveGiftPictureUrl(randomItem.giftId, randomItem.giftName),
        displayName: randomItem.username,
        profilePictureUrl: ''
      });
    }, 3200);
  }
}

function scheduleQueueLoop(): void {
  if (queueTimer !== null) clearTimeout(queueTimer);
  queueTimer = setTimeout(() => {
    if (!isBackgroundPaused() && giftQueue.length > 0) {
      processQueueTick();
      if (giftQueue.length > 250) {
        processQueueTick();
      }
    }
    scheduleQueueLoop();
  }, computeQueueDelayMs(giftQueue.length));
}

/* ───────── BOOTSTRAP ───────── */
void (async () => {
  initPhysics();
  setupStudioMode();
  setupTestMode();
  applyJarLocale(currentLocale);
  await loadGiftCatalog();
  await loadState();
  connect();
  renderCurrentLeaderboardItem();
  startLeaderboardCarousel();
  scheduleQueueLoop();
})();
