import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { t, type AppLocale } from '../shared/i18n';
import type {
  FishCategory,
  FishListVoicesQuery,
  FishListVoicesResult,
  FishSynthesizeRequest,
  FishSynthesizeResult,
  FishTestKeyResult,
  FishVoice,
  FishVoiceCategory
} from '../shared/types';
import type { AppLogger } from './logger';

export const FISH_API_BASE = 'https://api.fish.audio';
export const DEFAULT_FISH_MODEL = 's2.1-pro-free';
export const FISH_CATEGORIES = ['all', 'everyday', 'characters', 'celebrities', 'accents', 'singing'] as const;
const MAX_TTS_TEXT_CHARS = 500;

type ApiFishCategory = (typeof FISH_CATEGORIES)[number];

interface CuratedVoiceSeed {
  referenceId: string;
  name: string;
  category: FishVoiceCategory;
  languages: string[];
  tags: string[];
  description: string;
  recommended?: boolean;
  sampleAudioUrl: string;
}

const CURATED_SEEDS: readonly CuratedVoiceSeed[] = [
  {
    referenceId: '47d00a02c75f47b7877fe925ab66b5f2',
    name: 'Babidi',
    category: 'characters',
    languages: ['es'],
    tags: ['character-voice', 'anime', 'dragon-ball', 'energetic', 'recommended'],
    description: 'Voz clásica de Babidi en español, aguda y expresiva.',
    recommended: true,
    sampleAudioUrl: ''
  },
  {
    referenceId: '9f850ee9ada24b20a6866825eaefd3f8',
    name: 'Goku (Mario Castañeda)',
    category: 'characters',
    languages: ['es'],
    tags: ['male', 'anime', 'goku', 'character'],
    description: 'Voz clásica de anime en español latino.',
    sampleAudioUrl: 'https://platform.r2.fish.audio/task/66265341eb22496e970f39078a9225da.mp3'
  },
  {
    referenceId: 'bcdc2d4b044d4a6992d9260ce16715eb',
    name: 'Loquendo Clásico',
    category: 'characters',
    languages: ['es'],
    tags: ['male', 'loquendo', 'narration', 'classic'],
    description: 'Voz clásica estilo Loquendo para memes y directos.',
    sampleAudioUrl: 'https://platform.r2.fish.audio/task/2f7c9024036f484b82d65947026c3091.mp3'
  },
  {
    referenceId: '3f45a7fd7a614655a61eb7027b955783',
    name: 'Voz de Locutor',
    category: 'everyday',
    languages: ['es'],
    tags: ['male', 'narration', 'deep', 'clear'],
    description: 'Locutor español con tono grave y claro.',
    sampleAudioUrl: 'https://platform.r2.fish.audio/task/9c0265a65e544536abbd8176e0d9214f.mp3'
  },
  {
    referenceId: '35929683c49c4ec0bf779dc07d22620b',
    name: 'Chica (Español)',
    category: 'everyday',
    languages: ['es'],
    tags: ['female', 'young', 'conversational'],
    description: 'Voz femenina joven y natural en español.',
    sampleAudioUrl: 'https://platform.r2.fish.audio/task/f2314568bc764d01bbc6056d4ccb84ed.mp3'
  },
  {
    referenceId: '8d2c17a9b26d4d83888ea67a1ee565b2',
    name: 'Valentino Narrador',
    category: 'everyday',
    languages: ['es'],
    tags: ['male', 'narration', 'calm'],
    description: 'Narración pausada y profunda en español.',
    sampleAudioUrl: 'https://platform.r2.fish.audio/task/59ce7df6935c42249759327ddf70f37b.mp3'
  },
  {
    referenceId: 'acc8237220d8470985ec9be6c4c480a9',
    name: 'Hatsune Miku',
    category: 'singing',
    languages: ['es', 'en'],
    tags: ['female', 'singing', 'vocaloid', 'energetic'],
    description: 'Voz aguda estilo idol virtual.',
    sampleAudioUrl: 'https://platform.r2.fish.audio/task/543841a007194d9381029bedff4a82d2.mp3'
  },
  {
    referenceId: '0118a35dcb604837abe7961a43e13ba8',
    name: 'Kasane Teto (Español)',
    category: 'singing',
    languages: ['es'],
    tags: ['female', 'singing', 'character', 'energetic'],
    description: 'Voz expresiva estilo synth vocal en español.',
    sampleAudioUrl: 'https://platform.r2.fish.audio/task/41030975301c444c9b33961541dc27b8.mp3'
  },
  {
    referenceId: '4f7b3d2243ae422a8e4bd061abfb0fd6',
    name: 'L-gang (Acento Urbano)',
    category: 'accents',
    languages: ['es'],
    tags: ['male', 'accent', 'entertainment'],
    description: 'Voz con acento urbano en español.',
    sampleAudioUrl: 'https://platform.r2.fish.audio/task/d5dc752042fe49bbaf389afdb1d10568.mp3'
  }
];

export const CURATED_FISH_VOICES: readonly FishVoice[] = CURATED_SEEDS.map((voice) => ({
  ...voice,
  recommended: Boolean(voice.recommended),
  id: `fish:${voice.referenceId}`,
  source: 'curated'
}));

export function extractFishReferenceId(value: unknown): string {
  const raw = String(value ?? '').trim();
  const candidate = raw.startsWith('fish:') ? raw.slice(5).trim() : raw;
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(candidate)) {
    return '';
  }
  return candidate;
}

export interface RawFishModelItem {
  _id?: string;
  id?: string;
  referenceId?: string;
  title?: string;
  name?: string;
  category?: string;
  languages?: unknown[];
  tags?: unknown[];
  description?: string;
  recommended?: boolean;
  sampleAudioUrl?: string;
  samples?: Array<{ audio?: string }>;
  task_count?: number;
  taskCount?: number;
  source?: string;
}

function isApiFishCategory(value: string): value is ApiFishCategory {
  return (FISH_CATEGORIES as readonly string[]).includes(value);
}

export function classifyFishVoice(item: RawFishModelItem | null | undefined): FishVoiceCategory {
  const explicit = String(item?.category || '').toLowerCase();
  if (isApiFishCategory(explicit) && explicit !== 'all') {
    return explicit;
  }
  const haystack = [
    item?.title || item?.name || '',
    item?.description || '',
    ...(Array.isArray(item?.tags) ? item.tags.map(String) : [])
  ]
    .join(' ')
    .toLowerCase();

  if (/\b(sing|singing|vocaloid|utau|song|rap|canto|cantante)\b/.test(haystack)) {
    return 'singing';
  }
  if (/\b(accent|acento|dialect|british|australian|italian|mexican|argentin|scottish|irish)\b/.test(haystack)) {
    return 'accents';
  }
  if (/\b(celebrity|celebrities|actor|actress|streamer|youtuber|wwe|president|singer|famous)\b/.test(haystack)) {
    return 'celebrities';
  }
  if (/\b(character|character-voice|anime|cartoon|gaming|game|announcer|loquendo|goku|vegeta|naruto|meme)\b/.test(haystack)) {
    return 'characters';
  }
  return 'everyday';
}

export function normalizeFishModelItem(item: RawFishModelItem | null | undefined): FishVoice | null {
  const referenceId = extractFishReferenceId(item?._id || item?.referenceId || item?.id);
  if (!referenceId) return null;
  const languages = Array.isArray(item?.languages)
    ? item.languages.map((lang) => String(lang).toLowerCase()).filter(Boolean)
    : [];
  const tags = Array.isArray(item?.tags)
    ? item.tags.map((tag) => String(tag).trim()).filter(Boolean).slice(0, 8)
    : [];
  const sampleAudioUrl = String(item?.sampleAudioUrl || item?.samples?.[0]?.audio || '').trim();

  return {
    id: `fish:${referenceId}`,
    referenceId,
    name: String(item?.title || item?.name || referenceId).trim().slice(0, 100),
    category: classifyFishVoice(item),
    languages,
    tags,
    description: String(item?.description || '').trim().slice(0, 180),
    recommended: referenceId === '47d00a02c75f47b7877fe925ab66b5f2' || Boolean(item?.recommended),
    sampleAudioUrl,
    taskCount: Number(item?.task_count || item?.taskCount || 0) || 0,
    source: item?.source || 'api'
  };
}

export interface FishAudioServiceOptions {
  userDataDir?: string;
  fetchImpl?: typeof globalThis.fetch;
  logger?: Pick<AppLogger, 'warn'> | Console;
  getLocale?: () => AppLocale;
  maxMemoryEntries?: number;
  maxMemoryBytes?: number;
  maxDiskEntries?: number;
  maxDiskBytes?: number;
  diskTtlMs?: number;
  diskPruneIntervalMs?: number;
  synthesizeTimeoutMs?: number;
}

export interface FishListVoicesOptions extends FishListVoicesQuery {
  apiKey?: string;
}

export interface FishSynthesizeOptions extends FishSynthesizeRequest {
  apiKey?: string;
}

export interface FishCacheStats {
  memoryEntries: number;
  memoryBytes: number;
  diskEntries: number;
  diskBytes: number;
}

interface MemoryCacheEntry {
  buffer: Buffer;
  size: number;
  createdAt: number;
}

export class FishAudioService {
  readonly userDataDir: string;
  readonly cacheDir: string;
  readonly fetchImpl: typeof globalThis.fetch | undefined;
  readonly logger: Pick<AppLogger, 'warn'> | Console;
  readonly getLocale: () => AppLocale;
  readonly maxMemoryEntries: number;
  readonly maxMemoryBytes: number;
  readonly maxDiskEntries: number;
  readonly maxDiskBytes: number;
  readonly diskTtlMs: number;
  readonly diskPruneIntervalMs: number;
  readonly synthesizeTimeoutMs: number;

  private memoryCache = new Map<string, MemoryCacheEntry>();
  private memoryBytes = 0;
  private inFlight = new Map<string, Promise<FishSynthesizeResult>>();
  private lastDiskPruneAt = 0;
  private diskWriteQueue: Promise<void> = Promise.resolve();

  constructor({
    userDataDir = '',
    fetchImpl = globalThis.fetch,
    logger = console,
    getLocale = () => 'es',
    maxMemoryEntries = 50,
    maxMemoryBytes = 15 * 1024 * 1024,
    maxDiskEntries = 150,
    maxDiskBytes = 40 * 1024 * 1024,
    diskTtlMs = 24 * 60 * 60 * 1000,
    diskPruneIntervalMs = 60_000,
    synthesizeTimeoutMs = 8_000
  }: FishAudioServiceOptions = {}) {
    this.userDataDir = userDataDir || '';
    this.cacheDir = this.userDataDir ? path.join(this.userDataDir, 'tts-cache') : '';
    this.fetchImpl = fetchImpl;
    this.logger = logger;
    this.getLocale = getLocale;
    this.maxMemoryEntries = Math.max(1, Number(maxMemoryEntries) || 50);
    this.maxMemoryBytes = Math.max(1024, Number(maxMemoryBytes) || 15 * 1024 * 1024);
    this.maxDiskEntries = Math.max(1, Number(maxDiskEntries) || 150);
    this.maxDiskBytes = Math.max(1024, Number(maxDiskBytes) || 40 * 1024 * 1024);
    this.diskTtlMs = Math.max(60_000, Number(diskTtlMs) || 24 * 60 * 60 * 1000);
    const parsedPrune = Number(diskPruneIntervalMs);
    this.diskPruneIntervalMs = Number.isFinite(parsedPrune) && parsedPrune >= 0 ? parsedPrune : 60_000;
    const parsedTimeout = Number(synthesizeTimeoutMs);
    this.synthesizeTimeoutMs = Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? parsedTimeout : 8_000;
  }

  getCuratedVoices({
    query = '',
    category = 'all',
    language = ''
  }: { query?: string; category?: FishCategory | string; language?: string } = {}): FishVoice[] {
    const q = String(query || '').trim().toLowerCase();
    const cat: ApiFishCategory = isApiFishCategory(String(category)) ? (category as ApiFishCategory) : 'all';
    const lang = String(language || '').trim().toLowerCase();

    return CURATED_FISH_VOICES.filter((voice) => {
      if (cat !== 'all' && voice.category !== cat) return false;
      if (lang && !voice.languages.includes(lang)) return false;
      if (q) {
        const hay = `${voice.name} ${voice.description} ${voice.tags.join(' ')} ${voice.referenceId}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).map((voice) => ({ ...voice, languages: [...voice.languages], tags: [...voice.tags] }));
  }

  async testApiKey(apiKey: string): Promise<FishTestKeyResult> {
    const key = String(apiKey || '').trim();
    if (!key) {
      return {
        ok: false,
        valid: false,
        code: 'MISSING_API_KEY',
        error: t(this.getLocale(), 'fish.err.missingKey')
      };
    }
    if (typeof this.fetchImpl !== 'function') {
      return { ok: false, valid: false, code: 'NO_FETCH', error: t(this.getLocale(), 'fish.err.noFetch') };
    }

    try {
      const response = await this.fetchImpl(`${FISH_API_BASE}/wallet/self/api-credit`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${key}`,
          Accept: 'application/json'
        },
        signal: AbortSignal.timeout(10_000)
      });

      if (response.status === 401 || response.status === 403) {
        return {
          ok: false,
          valid: false,
          code: 'INVALID_API_KEY',
          error: t(this.getLocale(), 'fish.err.invalidKey')
        };
      }

      if (!response.ok) {
        return {
          ok: false,
          valid: false,
          code: 'HTTP_ERROR',
          error: t(this.getLocale(), 'fish.err.httpStatus', { status: response.status })
        };
      }

      let data: { credit?: string | number; balance?: string | number } | null = null;
      try {
        data = (await response.json()) as { credit?: string | number; balance?: string | number };
      } catch {
        data = null;
      }

      return {
        ok: true,
        valid: true,
        credit: data?.credit ?? data?.balance ?? null
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'error de red';
      return {
        ok: false,
        valid: false,
        code: 'NETWORK_ERROR',
        error: `No se pudo conectar con Fish Audio: ${message}`
      };
    }
  }

  async listVoices({
    apiKey = '',
    query = '',
    category = 'all',
    language = '',
    page = 1,
    pageSize = 24,
    selfOnly = false
  }: FishListVoicesOptions = {}): Promise<FishListVoicesResult> {
    const key = String(apiKey || '').trim();
    const cleanQuery = String(query || '').trim();
    const effectiveSelfOnly = Boolean(selfOnly || category === 'self');
    const cat: ApiFishCategory = isApiFishCategory(String(category)) ? (category as ApiFishCategory) : 'all';
    const lang = String(language || '').trim().toLowerCase();
    const pageNum = Math.max(1, Math.round(Number(page) || 1));
    const size = Math.max(1, Math.min(50, Math.round(Number(pageSize) || 24)));

    if (effectiveSelfOnly && !key) {
      return {
        ok: false,
        voices: [],
        total: 0,
        error: t(this.getLocale(), 'fish.err.selfNeedsKey')
      };
    }

    const curated =
      !effectiveSelfOnly && pageNum === 1
        ? this.getCuratedVoices({ query: cleanQuery, category: cat, language: lang })
        : [];

    if (typeof this.fetchImpl !== 'function') {
      return { ok: true, voices: curated, total: curated.length, source: 'curated' };
    }

    if (!key) {
      return {
        ok: true,
        voices: curated,
        total: curated.length,
        source: 'curated',
        needsApiKey: true
      };
    }

    try {
      const fetchSize =
        !effectiveSelfOnly && !cleanQuery && ['celebrities', 'accents', 'everyday'].includes(cat)
          ? Math.max(size, 50)
          : size;
      const url = new URL(`${FISH_API_BASE}/model`);
      url.searchParams.set('page_size', String(fetchSize));
      url.searchParams.set('page_number', String(pageNum));
      url.searchParams.set('sort_by', 'task_count');
      if (cleanQuery) url.searchParams.set('title', cleanQuery);
      if (lang) url.searchParams.set('language', lang);
      if (effectiveSelfOnly) url.searchParams.set('self_only', 'true');
      if (cat === 'singing' && !cleanQuery) url.searchParams.set('tags', 'singing');
      if (cat === 'characters' && !cleanQuery) url.searchParams.set('tags', 'character-voice');

      const headers: Record<string, string> = {
        Accept: 'application/json',
        Authorization: `Bearer ${key}`
      };

      const response = await this.fetchImpl(url.toString(), {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(10_000)
      });

      if (!response.ok) {
        const message =
          response.status === 401
            ? t(this.getLocale(), 'fish.err.invalidKeyShort')
            : t(this.getLocale(), 'fish.err.listHttpStatus', { status: response.status });
        return {
          ok: !effectiveSelfOnly && curated.length > 0,
          voices: curated,
          total: curated.length,
          source: 'curated',
          warning: curated.length > 0 ? message : undefined,
          error: effectiveSelfOnly || curated.length === 0 ? message : undefined
        };
      }

      const data = (await response.json()) as { items?: RawFishModelItem[]; total?: number };
      const rawItems = Array.isArray(data?.items) ? data.items : [];
      const apiVoices = rawItems
        .map((item) => normalizeFishModelItem(item))
        .filter((voice): voice is FishVoice => voice !== null)
        .filter((voice) => (cat === 'all' ? true : voice.category === cat || Boolean(cleanQuery)));

      const seen = new Set<string>();
      const merged: FishVoice[] = [];
      for (const voice of [...curated, ...apiVoices]) {
        if (seen.has(voice.referenceId)) continue;
        seen.add(voice.referenceId);
        merged.push(voice);
      }

      return {
        ok: true,
        voices: merged,
        total: Number(data?.total) || merged.length,
        source: apiVoices.length > 0 ? 'api+curated' : 'curated'
      };
    } catch (error) {
      const netMsg = error instanceof Error ? error.message : 'Error de red';
      this.logger?.warn?.('[fish-audio] error listando voces', netMsg);
      return {
        ok: !effectiveSelfOnly && curated.length > 0,
        voices: curated,
        total: curated.length,
        source: 'curated',
        warning: curated.length > 0 ? `No se pudo consultar el catálogo en línea: ${netMsg}` : undefined,
        error:
          effectiveSelfOnly || curated.length === 0
            ? `No se pudo consultar el catálogo en línea: ${netMsg}`
            : undefined
      };
    }
  }

  private buildCacheKey(params: {
    text: string;
    referenceId: string;
    model: string;
    speed: number;
  }): string {
    return crypto.createHash('sha256').update(JSON.stringify(params)).digest('hex');
  }

  private getMemoryCache(key: string): Buffer | null {
    const entry = this.memoryCache.get(key);
    if (!entry) return null;
    this.memoryCache.delete(key);
    this.memoryCache.set(key, entry);
    return entry.buffer;
  }

  private setMemoryCache(key: string, buffer: Buffer): void {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) return;
    if (buffer.length > this.maxMemoryBytes) return;

    const prev = this.memoryCache.get(key);
    if (prev) {
      this.memoryBytes -= prev.size;
      this.memoryCache.delete(key);
    }

    while (
      this.memoryCache.size >= this.maxMemoryEntries ||
      this.memoryBytes + buffer.length > this.maxMemoryBytes
    ) {
      const oldestKey = this.memoryCache.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = this.memoryCache.get(oldestKey);
      this.memoryCache.delete(oldestKey);
      this.memoryBytes -= oldest?.size || 0;
    }

    this.memoryCache.set(key, { buffer, size: buffer.length, createdAt: Date.now() });
    this.memoryBytes += buffer.length;
  }

  private async getDiskCache(key: string): Promise<Buffer | null> {
    if (!this.cacheDir) return null;
    const file = path.join(this.cacheDir, `${key}.mp3`);
    try {
      const stat = await fs.promises.stat(file);
      if (!stat.isFile()) return null;
      if (Date.now() - stat.mtimeMs > this.diskTtlMs) {
        await fs.promises.unlink(file).catch(() => {});
        return null;
      }
      const buffer = await fs.promises.readFile(file);
      if (!buffer.length) return null;
      const now = new Date();
      fs.promises.utimes(file, now, now).catch(() => {});
      return buffer;
    } catch {
      return null;
    }
  }

  private enqueueDiskWrite(key: string, buffer: Buffer): void {
    if (!this.cacheDir || !Buffer.isBuffer(buffer) || buffer.length === 0) return;
    if (buffer.length > this.maxDiskBytes) return;
    this.diskWriteQueue = this.diskWriteQueue
      .catch(() => {})
      .then(() => this.setDiskCache(key, buffer));
  }

  async flushDiskCache(): Promise<void> {
    await this.diskWriteQueue.catch(() => {});
  }

  private async setDiskCache(key: string, buffer: Buffer): Promise<void> {
    if (!this.cacheDir || !Buffer.isBuffer(buffer) || buffer.length === 0) return;
    if (buffer.length > this.maxDiskBytes) return;

    const file = path.join(this.cacheDir, `${key}.mp3`);
    const temp = `${file}.${process.pid}.${Date.now()}.${crypto.randomUUID().slice(0, 8)}.tmp`;
    try {
      await fs.promises.mkdir(this.cacheDir, { recursive: true });
      await fs.promises.writeFile(temp, buffer);
      await fs.promises.rename(temp, file);
      const now = Date.now();
      if (now - this.lastDiskPruneAt >= this.diskPruneIntervalMs) {
        this.lastDiskPruneAt = now;
        await this.pruneDiskCache();
      }
    } catch (error) {
      await fs.promises.unlink(temp).catch(() => {});
      const message = error instanceof Error ? error.message : String(error);
      this.logger?.warn?.('[fish-audio] no se pudo guardar caché en disco', message);
    }
  }

  private async pruneDiskCache(): Promise<void> {
    if (!this.cacheDir) return;
    try {
      const names = await fs.promises.readdir(this.cacheDir);
      const now = Date.now();
      const entries: Array<{ full: string; size: number; mtimeMs: number }> = [];
      let totalBytes = 0;

      for (const name of names) {
        if (!name.endsWith('.mp3')) continue;
        const full = path.join(this.cacheDir, name);
        try {
          const stat = await fs.promises.stat(full);
          if (!stat.isFile()) continue;
          if (now - stat.mtimeMs > this.diskTtlMs) {
            await fs.promises.unlink(full).catch(() => {});
            continue;
          }
          entries.push({ full, size: stat.size, mtimeMs: stat.mtimeMs });
          totalBytes += stat.size;
        } catch {
          // Ignorado
        }
      }

      if (entries.length <= this.maxDiskEntries && totalBytes <= this.maxDiskBytes) {
        return;
      }

      entries.sort((a, b) => a.mtimeMs - b.mtimeMs);
      while (
        entries.length > 0 &&
        (entries.length > this.maxDiskEntries || totalBytes > this.maxDiskBytes)
      ) {
        const oldest = entries.shift();
        if (!oldest) break;
        await fs.promises.unlink(oldest.full).catch(() => {});
        totalBytes -= oldest.size;
      }
    } catch {
      // Ignorado
    }
  }

  async clearCache(): Promise<{ ok: boolean }> {
    this.memoryCache.clear();
    this.memoryBytes = 0;
    await this.flushDiskCache();
    if (!this.cacheDir) return { ok: true };
    try {
      const names = await fs.promises.readdir(this.cacheDir);
      await Promise.all(
        names
          .filter((name) => name.endsWith('.mp3'))
          .map((name) => fs.promises.unlink(path.join(this.cacheDir, name)).catch(() => {}))
      );
    } catch {
      // El directorio puede no existir aún.
    }
    return { ok: true };
  }

  async getCacheStats(): Promise<FishCacheStats> {
    await this.flushDiskCache();
    let diskEntries = 0;
    let diskBytes = 0;
    if (this.cacheDir) {
      try {
        const names = await fs.promises.readdir(this.cacheDir);
        for (const name of names) {
          if (!name.endsWith('.mp3')) continue;
          const stat = await fs.promises.stat(path.join(this.cacheDir, name)).catch(() => null);
          if (stat?.isFile()) {
            diskEntries += 1;
            diskBytes += stat.size;
          }
        }
      } catch {
        // Ignorado
      }
    }
    return {
      memoryEntries: this.memoryCache.size,
      memoryBytes: this.memoryBytes,
      diskEntries,
      diskBytes
    };
  }

  async synthesize({
    apiKey = '',
    text = '',
    referenceId = '',
    model = DEFAULT_FISH_MODEL,
    speed = 1
  }: Partial<FishSynthesizeOptions> = {}): Promise<FishSynthesizeResult> {
    const cleanText = String(text || '').trim().replace(/\s+/g, ' ').slice(0, MAX_TTS_TEXT_CHARS);
    if (!cleanText) {
      return { ok: false, code: 'EMPTY_TEXT', error: 'El texto para sintetizar está vacío.' };
    }

    const cleanRef = extractFishReferenceId(referenceId);
    if (!cleanRef) {
      return {
        ok: false,
        code: 'INVALID_REFERENCE_ID',
        error: 'Falta un reference_id válido de Fish Audio.'
      };
    }

    const cleanModel = String(model || DEFAULT_FISH_MODEL).trim() || DEFAULT_FISH_MODEL;
    const numericSpeed = Number(speed);
    const cleanSpeed = Number.isFinite(numericSpeed)
      ? Math.max(0.5, Math.min(2, Number(numericSpeed.toFixed(2))))
      : 1;

    const cacheKey = this.buildCacheKey({
      text: cleanText,
      referenceId: cleanRef,
      model: cleanModel,
      speed: cleanSpeed
    });

    const memHit = this.getMemoryCache(cacheKey);
    if (memHit) {
      return {
        ok: true,
        audioBase64: memHit.toString('base64'),
        contentType: 'audio/mpeg',
        cached: 'memory'
      };
    }

    const existing = this.inFlight.get(cacheKey);
    if (existing) {
      return existing;
    }

    const key = String(apiKey || '').trim();
    if (!key) {
      const diskHit = await this.getDiskCache(cacheKey);
      if (diskHit) {
        this.setMemoryCache(cacheKey, diskHit);
        return {
          ok: true,
          audioBase64: diskHit.toString('base64'),
          contentType: 'audio/mpeg',
          cached: 'disk'
        };
      }
      return {
        ok: false,
        code: 'MISSING_API_KEY',
        error: t(this.getLocale(), 'fish.err.synthNeedsKey')
      };
    }

    if (typeof this.fetchImpl !== 'function') {
      const diskHit = await this.getDiskCache(cacheKey);
      if (diskHit) {
        this.setMemoryCache(cacheKey, diskHit);
        return {
          ok: true,
          audioBase64: diskHit.toString('base64'),
          contentType: 'audio/mpeg',
          cached: 'disk'
        };
      }
      return { ok: false, code: 'NO_FETCH', error: t(this.getLocale(), 'fish.err.noFetch') };
    }

    const task: Promise<FishSynthesizeResult> = (async () => {
      try {
        const diskHit = await this.getDiskCache(cacheKey);
        if (diskHit) {
          this.setMemoryCache(cacheKey, diskHit);
          return {
            ok: true,
            audioBase64: diskHit.toString('base64'),
            contentType: 'audio/mpeg',
            cached: 'disk'
          };
        }

        const body: {
          text: string;
          reference_id: string;
          format: 'mp3';
          prosody?: { speed: number };
        } = {
          text: cleanText,
          reference_id: cleanRef,
          format: 'mp3'
        };
        if (cleanSpeed !== 1) {
          body.prosody = { speed: cleanSpeed };
        }

        const response = await this.fetchImpl!(`${FISH_API_BASE}/v1/tts`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${key}`,
            'Content-Type': 'application/json',
            model: cleanModel
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(this.synthesizeTimeoutMs)
        });

        if (response.status === 401 || response.status === 403) {
          return {
            ok: false,
            code: 'INVALID_API_KEY',
            error: t(this.getLocale(), 'fish.err.invalidKey')
          };
        }
        if (response.status === 402 || response.status === 429) {
          return {
            ok: false,
            code: 'QUOTA_OR_RATE_LIMIT',
            error: t(this.getLocale(), 'fish.err.quota')
          };
        }
        if (!response.ok) {
          return {
            ok: false,
            code: 'HTTP_ERROR',
            error: t(this.getLocale(), 'fish.err.httpStatus', { status: response.status })
          };
        }

        const respContentType = String(response.headers?.get?.('content-type') || '').toLowerCase();
        if (respContentType.includes('application/json')) {
          return {
            ok: false,
            code: 'UNEXPECTED_JSON',
            error: t(this.getLocale(), 'fish.err.unexpectedJson')
          };
        }

        const arrayBuf = await response.arrayBuffer();
        const buffer = Buffer.from(arrayBuf);
        if (buffer.length === 0) {
          return {
            ok: false,
            code: 'EMPTY_AUDIO',
            error: t(this.getLocale(), 'fish.err.emptyAudio')
          };
        }

        this.setMemoryCache(cacheKey, buffer);
        this.enqueueDiskWrite(cacheKey, buffer);

        return {
          ok: true,
          audioBase64: buffer.toString('base64'),
          contentType: 'audio/mpeg',
          cached: false
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'network error';
        return {
          ok: false,
          code: 'NETWORK_ERROR',
          error: t(this.getLocale(), 'fish.err.synthError', { message })
        };
      } finally {
        this.inFlight.delete(cacheKey);
      }
    })();

    this.inFlight.set(cacheKey, task);
    return task;
  }
}
