import { localeFromVoiceLanguage, type AppLocale } from './i18n';
import type {
  FishSynthesizeRequest,
  FishSynthesizeResult,
  StreamEvent,
  TtsConfig,
  TtsVoiceProvider
} from './types';

export { localeFromVoiceLanguage };

export const MAX_CHAT_AGE_MS = 20_000;

export interface DuckableSoundEngine {
  duck(factor?: number): void;
  restore(): void;
}

export interface TtsQueueItemInput {
  id?: string;
  type?: 'chat' | 'gift' | string;
  text: string;
  msgId?: string;
  userId?: string;
  voiceProvider?: TtsVoiceProvider | string;
  voiceId?: string;
  voiceName?: string;
  voiceLanguage?: string;
  referenceId?: string;
  fishModel?: string;
  speed?: number;
  volume?: number;
  ducking?: boolean;
  duckingLevel?: number;
  antiSpam?: boolean;
  maxChars?: number;
  enqueuedAt?: number;
  test?: boolean;
  skipCache?: boolean;
}

export interface TtsQueueItem extends TtsQueueItemInput {
  id: string;
  msgId: string;
  userId: string;
  text: string;
  enqueuedAt: number;
}

export interface TtsQueueState {
  speaking: boolean;
  current: TtsQueueItem | null;
  queueLength: number;
  isMuted: boolean;
}

export type FishSynthesizerFn = (
  payload: FishSynthesizeRequest
) => Promise<FishSynthesizeResult> | FishSynthesizeResult;

export interface TTSQueueOptions {
  soundEngine?: DuckableSoundEngine | null;
  onStateChange?: ((state: TtsQueueState) => void) | null;
  onDuckChange?: ((active: boolean, level: number) => void) | null;
  maxQueueSize?: number;
  fishSynthesizer?: FishSynthesizerFn | null;
}

interface PlaybackError extends Error {
  playbackStarted?: boolean;
}

interface PrefetchSlot {
  key: string;
  promise: Promise<FishSynthesizeResult>;
}

interface AbortSignalResult {
  __aborted: true;
}

export function filterTtsText(
  rawText: unknown,
  { antiSpam = false, maxChars = 120 }: { antiSpam?: boolean; maxChars?: number } = {}
): string {
  if (!rawText) return '';
  let clean = String(rawText).trim();

  if (antiSpam) {
    // Omite comandos tipo !song, /help, .play, #tag
    if (/^[!/.#]/i.test(clean)) return '';

    // Colapsa letras repetidas a un máximo de 2 consecutivas (ej. "holaaaaa" -> "holaa")
    clean = clean.replace(/(.)\1{2,}/gu, '$1$1');

    // Colapsa palabras repetidas sucesivamente con soporte Unicode (ej. "jaja jaja jaja jaja" -> "jaja jaja")
    clean = clean.replace(/(?<!\p{L})(\p{L}+)(?:\s+\1){2,}(?!\p{L})/giu, '$1 $1');

    // Descarta mensajes que sean solo signos o sin contenido inteligible (soporte Unicode completo)
    if (!/[\p{L}\p{N}]/u.test(clean)) {
      return '';
    }
  }

  // Límite de caracteres alineado con config (20..500, default 120)
  const rawMax = Number(maxChars);
  const limit = Math.max(20, Math.min(500, Number.isFinite(rawMax) ? Math.round(rawMax) : 120));
  if (clean.length > limit) {
    clean = clean.slice(0, limit).trim();
  }

  return clean;
}

export function formatChatTTS(
  username: unknown,
  message: unknown,
  options: boolean | { readUsername?: boolean } = {}
): string {
  const name = String(username || '').trim();
  const text = String(message || '').trim();
  if (!text) return '';
  const readUsername =
    typeof options === 'boolean'
      ? options
      : options && typeof options === 'object'
        ? options.readUsername !== false
        : true;
  if (!readUsername || !name) return text;
  return `${name}: ${text}`;
}

export function shouldReadChatMessage(
  event: Partial<StreamEvent> | null | undefined,
  ttsConfig: Partial<TtsConfig> = {}
): boolean {
  if (!event || event.type !== 'chat') return false;
  if (ttsConfig.chatEnabled === false) return false;
  if (event.test) return true;
  if (!ttsConfig.filterChatByRole) return true;

  if (ttsConfig.allowModerators !== false && event.isModerator) return true;
  if (ttsConfig.allowSubscribers !== false && (event.isSubscriber || event.isSuperFan)) return true;
  if (ttsConfig.allowHighlighted !== false && event.isHighlighted) return true;
  if (ttsConfig.allowFriends === true && event.isFriend) return true;
  if (ttsConfig.allowFollowers === true && event.isFollower) return true;
  if (
    ttsConfig.allowGifter === true &&
    Number(event.gifterLevel || 0) >= Math.max(1, Number(ttsConfig.minGifterLevel || 1))
  ) {
    return true;
  }
  if (
    ttsConfig.allowMember === true &&
    Number(event.memberLevel || 0) >= Math.max(1, Number(ttsConfig.minMemberLevel || 1))
  ) {
    return true;
  }

  return false;
}

export function formatGiftTTS(
  username: unknown,
  giftName: unknown,
  count = 1,
  locale: AppLocale = 'es'
): string {
  const defaultUser = locale === 'en' ? 'Someone' : locale === 'pt' ? 'Alguém' : 'Alguien';
  const defaultGift = locale === 'en' ? 'a gift' : locale === 'pt' ? 'um presente' : 'un regalo';
  const verb = locale === 'en' ? 'sent' : locale === 'pt' ? 'enviou' : 'envió';
  const name = String(username || defaultUser).trim();
  const gift = String(giftName || defaultGift).trim();
  const repeat = Number(count) || 1;
  if (repeat > 1) {
    return `${name} ${verb} ${repeat} ${gift}`;
  }
  return `${name} ${verb} ${gift}`;
}

export class TTSQueue {
  soundEngine: DuckableSoundEngine | null;
  onStateChange: (state: TtsQueueState) => void;
  onDuckChange: ((active: boolean, level: number) => void) | null;
  maxQueueSize: number;
  fishSynthesizer: FishSynthesizerFn | null;
  queue: TtsQueueItem[];
  seenMsgIds: Set<string>;
  isSpeaking: boolean;
  isPlayingAudio: boolean;
  currentItem: TtsQueueItem | null;
  currentAbort: (() => void) | null;
  currentUtterance: SpeechSynthesisUtterance | null;
  lastLocalCancelAt: number;
  isMuted: boolean;
  #prefetch: PrefetchSlot | null;
  #isDucked: boolean;
  #lastDuckLevel: number;

  constructor({
    soundEngine = null,
    onStateChange = null,
    onDuckChange = null,
    maxQueueSize = 5,
    fishSynthesizer = null
  }: TTSQueueOptions = {}) {
    this.soundEngine = soundEngine;
    this.onStateChange = onStateChange || (() => {});
    this.onDuckChange = typeof onDuckChange === 'function' ? onDuckChange : null;
    this.maxQueueSize = Math.max(1, Number(maxQueueSize) || 5);
    this.fishSynthesizer = typeof fishSynthesizer === 'function' ? fishSynthesizer : null;
    this.queue = [];
    this.seenMsgIds = new Set();
    this.isSpeaking = false;
    this.isPlayingAudio = false;
    this.currentItem = null;
    this.currentAbort = null;
    this.currentUtterance = null;
    this.lastLocalCancelAt = 0;
    this.isMuted = false;
    this.#prefetch = null;
    this.#isDucked = false;
    this.#lastDuckLevel = 0.25;
  }

  setFishSynthesizer(fn: FishSynthesizerFn | null): void {
    this.fishSynthesizer = typeof fn === 'function' ? fn : null;
  }

  clearPrefetch(): void {
    this.#prefetch = null;
  }

  clearAudioCache(): void {
    this.clearPrefetch();
  }

  enqueue(item: TtsQueueItemInput | null | undefined): void {
    if (this.isMuted) return;
    if (!item || !item.text) return;
    const msgId = item.msgId ? String(item.msgId) : '';
    if (msgId) {
      if (this.seenMsgIds.has(msgId)) return;
      this.seenMsgIds.add(msgId);
      if (this.seenMsgIds.size > 2000) {
        const oldest = this.seenMsgIds.values().next().value;
        if (oldest !== undefined) this.seenMsgIds.delete(oldest);
      }
    }
    const cleanText = filterTtsText(item.text, {
      antiSpam: Boolean(item.antiSpam),
      maxChars: item.maxChars ?? 120
    });
    if (!cleanText) return;

    const now = Date.now();
    this.queue.push({
      ...item,
      msgId,
      userId: item.userId ? String(item.userId) : '',
      text: cleanText,
      enqueuedAt: Number(item.enqueuedAt) || now,
      id: item.id || `tts_${now}_${Math.random().toString(36).slice(2, 6)}`
    });

    this.queue = this.queue.filter((entry) => !this.#isExpiredChat(entry, now));
    if (this.queue.length > this.maxQueueSize) {
      this.queue = this.queue.slice(-this.maxQueueSize);
    }

    this.#notify();
    if (this.isSpeaking) {
      if (this.isPlayingAudio) this.#prefetchNextFish();
    } else {
      void this.#process();
    }
  }

  removeByModeration({
    deleteMsgIds = [],
    deleteUserIds = []
  }: { deleteMsgIds?: string[]; deleteUserIds?: string[] } = {}): number {
    const msgSet = new Set(
      (Array.isArray(deleteMsgIds) ? deleteMsgIds : []).map((id) => String(id)).filter(Boolean)
    );
    const userSet = new Set(
      (Array.isArray(deleteUserIds) ? deleteUserIds : []).map((id) => String(id)).filter(Boolean)
    );
    if (msgSet.size === 0 && userSet.size === 0) return 0;

    for (const id of msgSet) {
      this.seenMsgIds.add(id);
      if (this.seenMsgIds.size > 2000) {
        const oldest = this.seenMsgIds.values().next().value;
        if (oldest !== undefined) this.seenMsgIds.delete(oldest);
      }
    }

    const matches = (entry: TtsQueueItem | null): boolean => {
      if (!entry) return false;
      if (entry.msgId && msgSet.has(String(entry.msgId))) return true;
      if (entry.userId && userSet.has(String(entry.userId))) return true;
      return false;
    };

    const before = this.queue.length;
    this.queue = this.queue.filter((entry) => !matches(entry));
    let removed = before - this.queue.length;

    if (
      this.#prefetch &&
      !this.queue.some((entry) => this.#fishParams(entry).cacheKey === this.#prefetch?.key)
    ) {
      this.#prefetch = null;
    }

    if (this.currentItem && matches(this.currentItem)) {
      removed += 1;
      this.skip();
    } else if (removed > 0) {
      this.#notify();
    }

    return removed;
  }

  skip(): void {
    if (this.currentAbort) {
      try {
        this.currentAbort();
      } catch (err) {
        console.warn('[tts] error al saltar mensaje', err);
      }
      this.currentAbort = null;
    }
  }

  clear(): void {
    this.queue = [];
    this.#prefetch = null;
    this.skip();
    this.#releaseDuck();
    this.#notify();
  }

  mute(muted: boolean): void {
    this.isMuted = Boolean(muted);
    if (this.isMuted) {
      this.clear();
    } else {
      this.#notify();
    }
  }

  #applyDuck(level: number): void {
    const safeLevel = Math.max(0, Math.min(1, Number.isFinite(level) ? level : 0.25));
    if (this.soundEngine) {
      this.soundEngine.duck(safeLevel);
    }
    const changed = !this.#isDucked || this.#lastDuckLevel !== safeLevel;
    this.#isDucked = true;
    this.#lastDuckLevel = safeLevel;
    if (changed && this.onDuckChange) {
      try {
        this.onDuckChange(true, safeLevel);
      } catch {
        // Ignored.
      }
    }
  }

  #releaseDuck(): void {
    if (this.soundEngine) {
      this.soundEngine.restore();
    }
    if (this.#isDucked) {
      this.#isDucked = false;
      if (this.onDuckChange) {
        try {
          this.onDuckChange(false, 1);
        } catch {
          // Ignored.
        }
      }
    }
  }

  #notify(): void {
    try {
      this.onStateChange({
        speaking: this.isSpeaking,
        current: this.currentItem,
        queueLength: this.queue.length,
        isMuted: this.isMuted
      });
    } catch {
      // Ignored.
    }
  }

  #isFishItem(item: TtsQueueItem | null | undefined): boolean {
    const rawVoiceId = String(item?.voiceId || '');
    return (
      rawVoiceId.startsWith('fish:') ||
      (!rawVoiceId.startsWith('google:') &&
        !rawVoiceId.startsWith('local:') &&
        item?.voiceProvider === 'fish')
    );
  }

  #fishParams(item: TtsQueueItem): {
    referenceId: string;
    speed: number;
    model: string | undefined;
    cacheKey: string;
  } {
    const voiceId = String(item?.voiceId || '');
    const referenceId = String(
      item?.referenceId || (voiceId.startsWith('fish:') ? voiceId.slice(5) : '')
    ).trim();
    const speed = item?.speed ?? 1;
    const model = item?.fishModel || undefined;
    const cacheKey = `${item?.fishModel || 'default'}|${referenceId}|${speed}|${item?.text || ''}`;
    return { referenceId, speed, model, cacheKey };
  }

  #isExpiredChat(item: TtsQueueItem | null | undefined, now = Date.now()): boolean {
    return Boolean(
      item?.type === 'chat' && !item?.test && item.enqueuedAt > 0 && now - item.enqueuedAt > MAX_CHAT_AGE_MS
    );
  }

  #prefetchNextFish(): void {
    if (
      this.isMuted ||
      typeof this.fishSynthesizer !== 'function' ||
      this.queue.length === 0 ||
      this.#prefetch !== null
    ) {
      return;
    }
    const now = Date.now();
    const next = this.queue.find((candidate) => !this.#isExpiredChat(candidate, now));
    if (!next || next.skipCache || !this.#isFishItem(next)) return;
    const { referenceId, model, cacheKey } = this.#fishParams(next);
    if (!referenceId) return;

    const synth = this.fishSynthesizer;
    const promise: Promise<FishSynthesizeResult> = Promise.resolve()
      .then(() =>
        synth({
          text: next.text,
          referenceId,
          model,
          speed: next.speed
        })
      )
      .catch((err: unknown) => ({
        ok: false,
        error: err instanceof Error ? err.message : 'Error al sintetizar en Fish Audio'
      }));

    this.#prefetch = { key: cacheKey, promise };
  }

  async #process(): Promise<void> {
    if (this.isSpeaking || this.queue.length === 0 || this.isMuted) return;

    const now = Date.now();
    let item: TtsQueueItem | null = null;
    while (this.queue.length > 0) {
      const candidate = this.queue.shift();
      if (!candidate || this.#isExpiredChat(candidate, now)) continue;
      item = candidate;
      break;
    }
    if (!item) {
      this.#releaseDuck();
      this.#notify();
      return;
    }

    this.isSpeaking = true;
    this.currentItem = item;
    this.#notify();

    const rawDuck = Number(item.duckingLevel ?? 0.25);
    const duckLevel = Number.isFinite(rawDuck) ? rawDuck : 0.25;
    const ducking = item.ducking !== false;
    if (ducking) {
      this.#applyDuck(duckLevel);
    } else {
      this.#releaseDuck();
    }

    const rawVoiceId = String(item.voiceId || '');
    const resolvedLang =
      item.voiceLanguage ||
      (rawVoiceId.startsWith('google:') ? rawVoiceId.slice(7) : '') ||
      'es-ES';
    const isFish = this.#isFishItem(item);

    try {
      if (this.isMuted) return;
      if (isFish) {
        try {
          await this.#speakFish(item);
        } catch (fishError) {
          console.warn('[tts] Fish Audio falló, intentando voz local', fishError);
          const playbackStarted = Boolean((fishError as PlaybackError | null)?.playbackStarted);
          if (!this.isMuted && !playbackStarted) {
            this.isPlayingAudio = true;
            this.#prefetchNextFish();
            await this.#speakLocal({
              ...item,
              voiceProvider: 'local',
              voiceId: 'local',
              voiceLanguage: resolvedLang
            });
          }
        }
      } else {
        const normalizedItem: TtsQueueItem = rawVoiceId.startsWith('google:')
          ? { ...item, voiceProvider: 'local', voiceId: 'local', voiceLanguage: resolvedLang }
          : { ...item, voiceProvider: 'local', voiceLanguage: resolvedLang };
        this.isPlayingAudio = true;
        this.#prefetchNextFish();
        await this.#speakLocal(normalizedItem);
      }
    } catch (err) {
      console.warn('[tts] error durante la reproducción de voz', err);
    } finally {
      this.isSpeaking = false;
      this.isPlayingAudio = false;
      this.currentItem = null;
      this.currentAbort = null;

      if (this.queue.length === 0 || this.isMuted) {
        this.#releaseDuck();
      }
      this.#notify();
      void this.#process();
    }
  }

  async #speakFish(item: TtsQueueItem): Promise<void> {
    const { referenceId, model, cacheKey } = this.#fishParams(item);
    if (!referenceId) {
      throw new Error('Falta reference_id de Fish Audio');
    }

    let inFlightPrefetch: Promise<FishSynthesizeResult> | null = null;
    if (!item.skipCache && this.#prefetch?.key === cacheKey) {
      inFlightPrefetch = this.#prefetch.promise;
      this.#prefetch = null;
    } else if (this.#prefetch) {
      this.#prefetch = null;
    }

    if (!inFlightPrefetch && typeof this.fishSynthesizer !== 'function') {
      throw new Error('Sintetizador de Fish Audio no disponible');
    }

    let aborted = false;
    let resolveAbort: ((val: AbortSignalResult) => void) | null = null;
    const abortPromise = new Promise<AbortSignalResult>((resolve) => {
      resolveAbort = resolve;
    });
    this.currentAbort = () => {
      aborted = true;
      resolveAbort?.({ __aborted: true });
    };

    const synth = this.fishSynthesizer;
    const synthPromise: Promise<FishSynthesizeResult> =
      inFlightPrefetch ||
      Promise.resolve()
        .then(() =>
          synth!({
            text: item.text,
            referenceId,
            model,
            speed: item.speed
          })
        )
        .catch((err: unknown) => ({
          ok: false,
          error: err instanceof Error ? err.message : 'Error al sintetizar en Fish Audio'
        }));

    let result: FishSynthesizeResult | AbortSignalResult;
    try {
      result = await Promise.race([synthPromise, abortPromise]);
    } finally {
      this.currentAbort = null;
    }

    if (aborted || '__aborted' in result || this.isMuted) {
      return;
    }
    if (!result || !result.ok || (!result.audioBase64 && !result.audioUrl)) {
      throw new Error(result?.error || 'Fish Audio no devolvió audio');
    }

    const audioSrc =
      result.audioUrl || `data:${result.contentType || 'audio/mpeg'};base64,${result.audioBase64}`;

    if (this.isMuted) return;
    this.isPlayingAudio = true;
    this.#prefetchNextFish();
    try {
      await this.#playAudioUrl(audioSrc, item.volume, 'No se pudo reproducir audio de Fish Audio');
    } finally {
      this.isPlayingAudio = false;
    }
  }

  #playAudioUrl(
    url: string,
    volume = 0.8,
    errorMessage = 'No se pudo reproducir audio de TTS'
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const audio = new Audio(url);
      audio.preload = 'auto';
      const rawVolume = Number(volume ?? 0.8);
      const safeVolume = Number.isFinite(rawVolume) ? rawVolume : 0.8;
      audio.volume = Math.max(0, Math.min(1, safeVolume));

      let settled = false;
      let started = false;
      let timer: ReturnType<typeof setTimeout> | null = null;

      const onPlaying = (): void => {
        started = true;
      };

      const cleanup = (): void => {
        if (timer !== null) clearTimeout(timer);
        this.currentAbort = null;
        audio.removeEventListener('playing', onPlaying);
        audio.removeEventListener('ended', onEnd);
        audio.removeEventListener('error', onError);
      };

      const onEnd = (): void => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };

      const onError = (): void => {
        if (settled) return;
        settled = true;
        cleanup();
        const err: PlaybackError = new Error(errorMessage);
        err.playbackStarted = started || Number(audio.currentTime || 0) > 0;
        reject(err);
      };

      this.currentAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        try {
          audio.pause();
          audio.src = '';
        } catch {
          // Ignored.
        }
        resolve();
      };

      audio.addEventListener('playing', onPlaying, { once: true });
      audio.addEventListener('ended', onEnd, { once: true });
      audio.addEventListener('error', onError, { once: true });

      timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          cleanup();
          try {
            audio.pause();
            audio.src = '';
          } catch {
            // Ignored.
          }
          resolve();
        }
      }, 15_000);

      audio.play().then(
        () => {
          started = true;
        },
        (err: unknown) => {
          if (!settled) {
            settled = true;
            cleanup();
            if (err && typeof err === 'object') {
              (err as PlaybackError).playbackStarted = started;
            }
            reject(err);
          }
        }
      );
    });
  }

  #speakLocal(item: TtsQueueItem): Promise<void> {
    return new Promise((resolve) => {
      if (this.isMuted || typeof window === 'undefined' || !window.speechSynthesis) {
        resolve();
        return;
      }

      let settled = false;
      let spoke = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      let startTimer: ReturnType<typeof setTimeout> | null = null;
      const synth = window.speechSynthesis;

      const utterance = new SpeechSynthesisUtterance(item.text);
      const voices = synth.getVoices() || [];
      const voiceName = item.voiceId?.startsWith('local:')
        ? item.voiceId.slice(6)
        : item.voiceName || '';
      const match = voiceName
        ? voices.find((v) => v.name === voiceName || v.voiceURI === voiceName)
        : null;
      if (match) {
        utterance.voice = match;
        utterance.lang = match.lang;
      } else {
        utterance.lang = item.voiceLanguage || 'es-ES';
      }

      const rawVolume = Number(item.volume ?? 0.8);
      const safeVolume = Number.isFinite(rawVolume) ? rawVolume : 0.8;
      utterance.volume = Math.max(0, Math.min(1, safeVolume));
      this.currentUtterance = utterance;

      const cancelSynth = (): void => {
        try {
          if (typeof synth.cancel === 'function') {
            synth.cancel();
            this.lastLocalCancelAt = Date.now();
          }
        } catch {
          // Ignored.
        }
      };

      const cleanup = (): void => {
        if (timer !== null) clearTimeout(timer);
        if (startTimer !== null) clearTimeout(startTimer);
        utterance.onend = null;
        utterance.onerror = null;
        this.currentAbort = null;
        this.currentUtterance = null;
      };

      const done = (): void => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };

      utterance.onend = done;
      utterance.onerror = (e) => {
        console.warn('[tts:local] error', e);
        done();
      };

      this.currentAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        if (spoke || synth.speaking || synth.pending) {
          cancelSynth();
        }
        resolve();
      };

      timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          cleanup();
          cancelSynth();
          resolve();
        }
      }, 15_000);

      const startSpeak = (): void => {
        if (settled || this.isMuted) {
          done();
          return;
        }
        try {
          if (synth.paused) {
            try {
              synth.resume();
            } catch {
              // Ignored.
            }
          }
          spoke = true;
          synth.speak(utterance);
        } catch {
          done();
        }
      };

      if (synth.speaking || synth.pending) {
        cancelSynth();
        startTimer = setTimeout(startSpeak, 40);
      } else {
        const sinceCancel = Date.now() - this.lastLocalCancelAt;
        if (sinceCancel >= 0 && sinceCancel < 40) {
          startTimer = setTimeout(startSpeak, 40 - sinceCancel);
        } else {
          startSpeak();
        }
      }
    });
  }
}
