import type { PlayableSound } from './types';
import { BUILTIN_SOUNDS } from './utils';

export { BUILTIN_SOUNDS };

interface AudioWindow {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

interface TrackedAudio extends HTMLAudioElement {
  __stoppedByUser?: boolean;
}

interface QueuedSound {
  sound: PlayableSound | null | undefined;
  volume: number;
  repeat: number;
  resolve: () => void;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function note(
  ctx: AudioContext,
  destination: AudioNode,
  frequency: number,
  start: number,
  duration: number,
  type: OscillatorType = 'sine',
  gain = 0.22
): void {
  const oscillator = ctx.createOscillator();
  const envelope = ctx.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, start);
  envelope.gain.setValueAtTime(0.0001, start);
  envelope.gain.exponentialRampToValueAtTime(gain, start + 0.015);
  envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  oscillator.connect(envelope);
  envelope.connect(destination);
  oscillator.start(start);
  oscillator.stop(start + duration + 0.03);
}

export class SoundEngine {
  context: AudioContext | null;
  queue: QueuedSound[];
  isPlayingQueue: boolean;
  queueGeneration: number;
  activeNodes: Map<GainNode, number>;
  activeAudio: Map<TrackedAudio, number>;
  isDucked: boolean;
  duckFactor: number;

  constructor() {
    this.context = null;
    this.queue = [];
    this.isPlayingQueue = false;
    this.queueGeneration = 0;
    this.activeNodes = new Map();
    this.activeAudio = new Map();
    this.isDucked = false;
    this.duckFactor = 0.25;
  }

  duck(factor = 0.25): void {
    this.isDucked = true;
    const parsed = Number(factor);
    this.duckFactor = Math.max(0, Math.min(1, Number.isFinite(parsed) ? parsed : 0.25));
    for (const [audio, baseVol] of this.activeAudio.entries()) {
      try {
        audio.volume = Math.max(0, Math.min(1, baseVol * this.duckFactor));
      } catch {
        // Ignored.
      }
    }
    for (const [node, baseVol] of this.activeNodes.entries()) {
      try {
        const target = Math.max(0, Math.min(1.5, baseVol * this.duckFactor));
        if (this.context) {
          node.gain.setValueAtTime(node.gain.value, this.context.currentTime);
          node.gain.linearRampToValueAtTime(target, this.context.currentTime + 0.05);
        } else {
          node.gain.value = target;
        }
      } catch {
        // Ignored.
      }
    }
  }

  restore(): void {
    this.isDucked = false;
    for (const [audio, baseVol] of this.activeAudio.entries()) {
      try {
        audio.volume = Math.max(0, Math.min(1, baseVol));
      } catch {
        // Ignored.
      }
    }
    for (const [node, baseVol] of this.activeNodes.entries()) {
      try {
        const target = Math.max(0, Math.min(1.5, baseVol));
        if (this.context) {
          node.gain.setValueAtTime(node.gain.value, this.context.currentTime);
          node.gain.linearRampToValueAtTime(target, this.context.currentTime + 0.08);
        } else {
          node.gain.value = target;
        }
      } catch {
        // Ignored.
      }
    }
  }

  async unlock(): Promise<boolean> {
    if (!this.context) {
      const win = typeof window !== 'undefined' ? (window as unknown as AudioWindow) : undefined;
      const AudioCtx = win?.AudioContext || win?.webkitAudioContext;
      if (!AudioCtx) return false;
      this.context = new AudioCtx();
    }
    const ctx = this.context;
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    return ctx.state === 'running';
  }

  play(sound: PlayableSound | null | undefined, volume = 1): Promise<void> {
    const repeat = Math.max(1, Math.min(50, Math.round(Number(sound?.repeat) || 1)));
    const parsedVol = Number(volume);
    const safeVolume = Math.max(0, Math.min(2, Number.isFinite(parsedVol) ? parsedVol : 0));
    return new Promise((resolve) => {
      this.queue.push({ sound, volume: safeVolume, repeat, resolve });
      void this.#drainQueue();
    });
  }

  async #drainQueue(): Promise<void> {
    if (this.isPlayingQueue) return;
    this.isPlayingQueue = true;
    const gen = this.queueGeneration;

    try {
      while (this.queue.length > 0 && gen === this.queueGeneration) {
        const item = this.queue.shift();
        if (!item) break;
        try {
          for (let i = 0; i < item.repeat; i += 1) {
            if (gen !== this.queueGeneration) break;
            await this.#playOne(item.sound, item.volume);
          }
        } catch (error) {
          console.warn('[audio] no se pudo reproducir', error);
        } finally {
          item.resolve();
        }
      }
    } finally {
      if (gen === this.queueGeneration) {
        this.isPlayingQueue = false;
      }
    }
  }

  async preview(sound: PlayableSound | null | undefined, volume = 1): Promise<void> {
    if (!sound) return;
    this.stopAll();
    const gen = this.queueGeneration;
    const parsedVol = Number(volume);
    const safeVolume = Math.max(0, Math.min(2, Number.isFinite(parsedVol) ? parsedVol : 0));
    await this.unlock();
    if (gen !== this.queueGeneration) return;

    if (sound.kind === 'file' && sound.url) {
      await this.#startFile(sound.url, safeVolume, { waitForEnd: false });
      return;
    }

    if (!this.context) throw new Error('Audio no disponible.');
    this.#playBuiltin(sound.key || String(sound.id || '').replace('builtin:', ''), safeVolume).catch(
      (error) => console.warn('[audio] error en vista previa', error)
    );
  }

  async #playOne(sound: PlayableSound | null | undefined, volume: number): Promise<void> {
    if (!sound) return;
    await this.unlock();

    if (sound.kind === 'file' && sound.url) {
      await this.#startFile(sound.url, volume, { waitForEnd: true });
      return;
    }

    if (!this.context) return;
    await this.#playBuiltin(sound.key || String(sound.id || '').replace('builtin:', ''), volume);
  }

  async #startFile(
    url: string,
    volume: number,
    { waitForEnd = true, timeoutMs = 30_000 }: { waitForEnd?: boolean; timeoutMs?: number } = {}
  ): Promise<void> {
    const audio: TrackedAudio = new Audio(url);
    audio.preload = 'auto';
    const parsedVol = Number(volume);
    const baseVolume = Math.max(0, Math.min(1.5, Number.isFinite(parsedVol) ? parsedVol : 0));
    const effectiveVolume = this.isDucked
      ? Math.max(0, Math.min(1.5, baseVolume * this.duckFactor))
      : baseVolume;
    audio.volume = Math.max(0, Math.min(1, effectiveVolume));
    this.activeAudio.set(audio, baseVolume);

    const cleanup = (): void => {
      this.activeAudio.delete(audio);
    };
    audio.addEventListener('ended', cleanup, { once: true });
    audio.addEventListener('error', cleanup, { once: true });

    if (!waitForEnd) {
      try {
        await audio.play();
      } catch {
        cleanup();
        throw new Error('No se pudo reproducir el archivo de audio.');
      }
      return;
    }

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const done = (err?: unknown): void => {
        if (settled) return;
        settled = true;
        if (timer !== null) clearTimeout(timer);
        cleanup();
        if (err && !audio.__stoppedByUser) reject(err);
        else resolve();
      };
      timer = setTimeout(() => {
        try {
          audio.pause();
          audio.src = '';
        } catch {
          // Ignored.
        }
        done();
      }, Math.max(1000, Number(timeoutMs) || 30_000));

      audio.addEventListener('ended', () => done(), { once: true });
      audio.addEventListener(
        'error',
        () => done(new Error('No se pudo cargar o reproducir el archivo de audio.')),
        { once: true }
      );
      audio.play().catch((err) => done(err));
    });
  }

  async #playBuiltin(key: string, volume: number): Promise<void> {
    const ctx = this.context;
    if (!ctx) return;
    const master = ctx.createGain();
    const parsedVol = Number(volume);
    const baseVolume = Math.max(0, Math.min(1.5, Number.isFinite(parsedVol) ? parsedVol : 0));
    const effectiveVolume = this.isDucked
      ? Math.max(0, Math.min(1.5, baseVolume * this.duckFactor))
      : baseVolume;
    master.gain.value = effectiveVolume;
    master.connect(ctx.destination);
    this.activeNodes.set(master, baseVolume);

    const now = ctx.currentTime + 0.01;
    const safe = (
      frequency: number,
      duration: number,
      type: OscillatorType,
      gain: number
    ): void => note(ctx, master, frequency, now, duration, type, gain);

    switch (key) {
      case 'chime':
        [523.25, 659.25, 783.99, 1046.5].forEach((frequency, index) => {
          note(ctx, master, frequency, now + index * 0.085, 0.28, 'triangle', 0.16);
        });
        await wait(650);
        break;
      case 'pop':
        safe(180, 0.16, 'sine', 0.35);
        await wait(180);
        break;
      case 'sparkle':
        [1318.5, 1568, 2093, 2637].forEach((frequency, index) => {
          note(ctx, master, frequency, now + index * 0.055, 0.18, 'triangle', 0.12);
        });
        await wait(520);
        break;
      case 'horn':
        [261.63, 329.63, 392, 523.25].forEach((frequency) => {
          note(ctx, master, frequency, now, 0.55, 'sawtooth', 0.08);
        });
        note(ctx, master, 783.99, now + 0.2, 0.45, 'sawtooth', 0.06);
        await wait(800);
        break;
      case 'drum': {
        const buffer = ctx.createBuffer(1, ctx.sampleRate * 0.55, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let index = 0; index < data.length; index += 1) {
          const decay = Math.exp(-index / (ctx.sampleRate * 0.12));
          data[index] = (Math.random() * 2 - 1) * decay * 0.35;
        }
        const source = ctx.createBufferSource();
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 900;
        source.buffer = buffer;
        source.connect(filter);
        filter.connect(master);
        source.start(now);
        source.stop(now + 0.55);
        await wait(600);
        break;
      }
      case 'coin':
      default:
        safe(987.77, 0.12, 'sine', 0.28);
        note(ctx, master, 1318.51, now + 0.09, 0.2, 'sine', 0.24);
        await wait(330);
        break;
    }

    this.activeNodes.delete(master);
    try {
      master.disconnect();
    } catch {
      // El nodo ya puede estar desconectado.
    }
  }

  stopAll(): void {
    this.queueGeneration += 1;
    const pending = this.queue.splice(0);
    for (const item of pending) {
      try {
        item.resolve();
      } catch {
        // Ignored.
      }
    }
    this.isPlayingQueue = false;

    for (const [audio] of this.activeAudio.entries()) {
      try {
        audio.__stoppedByUser = true;
        audio.pause();
        audio.dispatchEvent(new Event('ended'));
      } catch {
        // Ignorado: el elemento ya terminó.
      }
    }
    this.activeAudio.clear();
    for (const [node] of this.activeNodes.entries()) {
      try {
        node.disconnect();
      } catch {
        // Ignorado: el nodo ya terminó.
      }
    }
    this.activeNodes.clear();
  }
}
