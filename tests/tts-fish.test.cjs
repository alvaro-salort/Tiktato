const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { SoundEngine, BUILTIN_SOUNDS } = require('../dist-app/lib/audio-engine.cjs');
const {
  MAX_CHAT_AGE_MS,
  filterTtsText,
  formatChatTTS,
  formatGiftTTS,
  shouldReadChatMessage,
  TTSQueue
} = require('../dist-app/lib/tts-engine.cjs');
const {
  CURATED_FISH_VOICES,
  FishAudioService,
  extractFishReferenceId
} = require('../dist-app/lib/fish-audio.cjs');

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'tiktato-fish-'));
}

function createFakeAudioEnv({ onPlay } = {}) {
  const instances = [];
  class FakeAudio {
    constructor(src) {
      this.src = src;
      this.preload = '';
      this.volume = 1;
      this.currentTime = 0;
      this.paused = false;
      this._listeners = new Map();
      instances.push(this);
    }
    addEventListener(type, fn, opts) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push({ fn, once: Boolean(opts?.once) });
    }
    removeEventListener(type, fn) {
      const list = this._listeners.get(type);
      if (!list) return;
      this._listeners.set(
        type,
        list.filter((entry) => entry.fn !== fn)
      );
    }
    dispatchEvent(event) {
      const type = typeof event === 'string' ? event : event.type;
      const list = [...(this._listeners.get(type) || [])];
      for (const entry of list) {
        if (entry.once) this.removeEventListener(type, entry.fn);
        entry.fn(event);
      }
      return true;
    }
    pause() {
      this.paused = true;
    }
    play() {
      if (typeof onPlay === 'function') {
        return onPlay(this);
      }
      setTimeout(() => {
        this.dispatchEvent({ type: 'playing' });
        setTimeout(() => this.dispatchEvent({ type: 'ended' }), 5);
      }, 2);
      return Promise.resolve();
    }
  }
  return { FakeAudio, instances };
}

function createFakeSpeechEnv() {
  const spoken = [];
  let cancelCount = 0;
  let lastCancelAt = 0;
  const speakTimes = [];
  let activeUtterance = null;

  class FakeUtterance {
    constructor(text) {
      this.text = text;
      this.lang = '';
      this.voice = null;
      this.volume = 1;
      this.onend = null;
      this.onerror = null;
    }
  }

  const speechSynthesis = {
    speaking: false,
    pending: false,
    paused: false,
    getVoices: () => [{ name: 'Microsoft Helena', voiceURI: 'Microsoft Helena', lang: 'es-ES' }],
    cancel() {
      cancelCount += 1;
      lastCancelAt = Date.now();
      this.speaking = false;
      this.pending = false;
      activeUtterance = null;
    },
    resume() {
      this.paused = false;
    },
    speak(utterance) {
      speakTimes.push({ text: utterance.text, at: Date.now(), sinceCancel: Date.now() - lastCancelAt });
      spoken.push(utterance);
      this.speaking = true;
      activeUtterance = utterance;
      setTimeout(() => {
        if (activeUtterance === utterance) {
          this.speaking = false;
          activeUtterance = null;
          utterance.onend?.();
        }
      }, 10);
    }
  };

  return {
    FakeUtterance,
    speechSynthesis,
    spoken,
    speakTimes,
    getCancelCount: () => cancelCount
  };
}

test('SoundEngine: duck(0), volumen hasta 1.5, restore y cancelación por stopAll/preview', async () => {
  assert.equal(BUILTIN_SOUNDS.length, 6);
  const origAudio = global.Audio;
  const origWindow = global.window;

  const { FakeAudio, instances } = createFakeAudioEnv({
    onPlay: () => Promise.resolve() // queda reproduciendo hasta ended/stopAll
  });
  global.Audio = FakeAudio;
  global.window = {
    AudioContext: class FakeAudioContext {
      constructor() {
        this.state = 'running';
        this.currentTime = 0;
        this.destination = {};
      }
      resume() {
        return Promise.resolve();
      }
      createGain() {
        return {
          gain: {
            value: 1,
            setValueAtTime(v) {
              this.value = v;
            },
            linearRampToValueAtTime(v) {
              this.value = v;
            }
          },
          connect() {},
          disconnect() {}
        };
      }
    }
  };

  try {
    const engine = new SoundEngine();
    await engine.unlock();

    // Nodo Gain activo con volumen 1.5
    const gainNode = engine.context.createGain();
    gainNode.gain.value = 1.5;
    engine.activeNodes.set(gainNode, 1.5);

    // Iniciar reproducción de archivo en cola
    const playPromise = engine.play({ kind: 'file', url: 'http://127.0.0.1:3477/sounds/a.mp3', repeat: 2 }, 0.8);
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(instances.length, 1);
    assert.equal(instances[0].volume, 0.8);

    // duck(0) debe silenciar completamente (no fallback a 0.25!)
    engine.duck(0);
    assert.equal(engine.isDucked, true);
    assert.equal(engine.duckFactor, 0);
    assert.equal(instances[0].volume, 0);
    assert.equal(gainNode.gain.value, 0);

    // restore() devuelve los volúmenes originales (0.8 en audio y 1.5 en GainNode)
    engine.restore();
    assert.equal(engine.isDucked, false);
    assert.equal(instances[0].volume, 0.8);
    assert.equal(gainNode.gain.value, 1.5);

    // stopAll cancela cola y resuelve promesa pendiente
    engine.stopAll();
    await playPromise;
    assert.equal(engine.activeAudio.size, 0);
    assert.equal(engine.queue.length, 0);

    // preview cancela reproducción anterior y reproduce la nueva
    await engine.preview({ kind: 'file', url: 'http://127.0.0.1:3477/sounds/prev.mp3' }, 0.6);
    assert.equal(instances.length, 2);
    assert.equal(instances[1].src, 'http://127.0.0.1:3477/sounds/prev.mp3');
    engine.stopAll();
  } finally {
    global.Audio = origAudio;
    global.window = origWindow;
  }
});

test('filterTtsText, formatChatTTS, formatGiftTTS y shouldReadChatMessage (7 roles + niveles mínimos)', () => {
  // Anti-spam Unicode
  assert.equal(filterTtsText('!song despacito', { antiSpam: true }), '');
  assert.equal(filterTtsText('/help', { antiSpam: true }), '');
  assert.equal(filterTtsText('.play', { antiSpam: true }), '');
  assert.equal(filterTtsText('#hashtag', { antiSpam: true }), '');
  assert.equal(filterTtsText('???!!!... 😊😊', { antiSpam: true }), '');
  assert.equal(filterTtsText('holaaaaaaa mundooooo', { antiSpam: true }), 'holaa mundoo');
  assert.equal(filterTtsText('jaja jaja jaja jaja', { antiSpam: true }), 'jaja jaja');
  assert.equal(filterTtsText('ñañá ñañá ñañá ñañá', { antiSpam: true }), 'ñañá ñañá');
  assert.equal(filterTtsText('a'.repeat(400), { antiSpam: false, maxChars: 40 }).length, 40);
  assert.equal(filterTtsText('a'.repeat(600), { antiSpam: false, maxChars: 999 }).length, 500);

  // Formateadores
  assert.equal(formatChatTTS('Ana', 'Hola', { readUsername: true }), 'Ana: Hola');
  assert.equal(formatChatTTS('Ana', 'Hola', { readUsername: false }), 'Hola');
  assert.equal(formatChatTTS('Ana', 'Hola', false), 'Hola');
  assert.equal(formatGiftTTS('Ana', 'Rosa', 1), 'Ana envió Rosa');
  assert.equal(formatGiftTTS('Ana', 'Rosa', 5), 'Ana envió 5 Rosa');

  // shouldReadChatMessage: los 7 roles + niveles mínimos
  const baseChat = { type: 'chat', comment: 'hola' };
  assert.equal(shouldReadChatMessage({ type: 'gift' }, { chatEnabled: true }), false);
  assert.equal(shouldReadChatMessage(baseChat, { chatEnabled: false }), false);
  assert.equal(shouldReadChatMessage({ ...baseChat, test: true }, { filterChatByRole: true }), true);
  assert.equal(shouldReadChatMessage(baseChat, { filterChatByRole: false }), true);

  const strictOff = {
    filterChatByRole: true,
    allowModerators: false,
    allowSubscribers: false,
    allowHighlighted: false,
    allowFriends: false,
    allowFollowers: false,
    allowGifter: false,
    allowMember: false
  };
  assert.equal(shouldReadChatMessage(baseChat, strictOff), false);
  assert.equal(shouldReadChatMessage({ ...baseChat, isModerator: true }, { ...strictOff, allowModerators: true }), true);
  assert.equal(shouldReadChatMessage({ ...baseChat, isSubscriber: true }, { ...strictOff, allowSubscribers: true }), true);
  assert.equal(shouldReadChatMessage({ ...baseChat, isSuperFan: true }, { ...strictOff, allowSubscribers: true }), true);
  assert.equal(shouldReadChatMessage({ ...baseChat, isHighlighted: true }, { ...strictOff, allowHighlighted: true }), true);
  assert.equal(shouldReadChatMessage({ ...baseChat, isFriend: true }, { ...strictOff, allowFriends: true }), true);
  assert.equal(shouldReadChatMessage({ ...baseChat, isFollower: true }, { ...strictOff, allowFollowers: true }), true);
  assert.equal(
    shouldReadChatMessage({ ...baseChat, gifterLevel: 4 }, { ...strictOff, allowGifter: true, minGifterLevel: 5 }),
    false
  );
  assert.equal(
    shouldReadChatMessage({ ...baseChat, gifterLevel: 5 }, { ...strictOff, allowGifter: true, minGifterLevel: 5 }),
    true
  );
  assert.equal(
    shouldReadChatMessage({ ...baseChat, memberLevel: 2 }, { ...strictOff, allowMember: true, minMemberLevel: 3 }),
    false
  );
  assert.equal(
    shouldReadChatMessage({ ...baseChat, memberLevel: 3 }, { ...strictOff, allowMember: true, minMemberLevel: 3 }),
    true
  );
});

test('TTSQueue: onDuckChange, prefetch único en ráfaga Fish, moderación, expiración 20s y mute', async () => {
  const origAudio = global.Audio;
  const origWindow = global.window;
  const origUtterance = global.SpeechSynthesisUtterance;
  const { FakeAudio } = createFakeAudioEnv({
    onPlay(audio) {
      setTimeout(() => {
        audio.dispatchEvent({ type: 'playing' });
        setTimeout(() => audio.dispatchEvent({ type: 'ended' }), 25);
      }, 2);
      return Promise.resolve();
    }
  });
  const speechEnv = createFakeSpeechEnv();
  global.Audio = FakeAudio;
  global.window = { speechSynthesis: speechEnv.speechSynthesis };
  global.SpeechSynthesisUtterance = speechEnv.FakeUtterance;

  try {
    const duckEvents = [];
    const synthCalls = [];
    const soundEngineStub = {
      ducked: [],
      restored: 0,
      duck(level) {
        this.ducked.push(level);
      },
      restore() {
        this.restored += 1;
      }
    };

    const queue = new TTSQueue({
      soundEngine: soundEngineStub,
      onDuckChange: (active, level) => duckEvents.push({ active, level }),
      fishSynthesizer: async (req) => {
        synthCalls.push(req.text);
        return { ok: true, audioBase64: Buffer.from(req.text).toString('base64'), contentType: 'audio/mpeg' };
      }
    });

    // Encolar 3 items Fish: el 2º se prefetchea mientras suena el 1º, pero el 3º NO todavía
    queue.enqueue({ text: 'Primero', msgId: 'm1', userId: 'u1', voiceId: 'fish:47d00a02c75f47b7877fe925ab66b5f2', ducking: true, duckingLevel: 0.2 });
    queue.enqueue({ text: 'Segundo', msgId: 'm2', userId: 'u2', voiceId: 'fish:47d00a02c75f47b7877fe925ab66b5f2', ducking: true, duckingLevel: 0.2 });
    queue.enqueue({ text: 'Tercero borrado', msgId: 'm3', userId: 'bad_user', voiceId: 'fish:47d00a02c75f47b7877fe925ab66b5f2', ducking: true, duckingLevel: 0.2 });
    // Chat expirado (> 20s) no debe reproducirse
    queue.enqueue({
      type: 'chat',
      text: 'Mensaje viejo expirado',
      msgId: 'm_old',
      userId: 'u4',
      voiceId: 'fish:47d00a02c75f47b7877fe925ab66b5f2',
      enqueuedAt: Date.now() - MAX_CHAT_AGE_MS - 5000
    });

    // Moderación elimina el 3º por userId antes de que suene
    const removed = queue.removeByModeration({ deleteUserIds: ['bad_user'], deleteMsgIds: ['future_ban'] });
    assert.equal(removed, 1);

    // Esperar a que termine Primero y Segundo
    await new Promise((r) => setTimeout(r, 150));

    assert.deepEqual(synthCalls, ['Primero', 'Segundo']);
    assert.deepEqual(duckEvents, [
      { active: true, level: 0.2 },
      { active: false, level: 1 }
    ]);
    assert.ok(soundEngineStub.restored >= 1);

    // Mensaje moderado futuro es ignorado por seenMsgIds
    queue.enqueue({ text: 'Nunca debe sonar', msgId: 'future_ban', voiceId: 'local' });
    assert.equal(queue.queue.length, 0);

    // mute(true) bloquea nuevos enqueue y libera ducking
    queue.mute(true);
    queue.enqueue({ text: 'Silenciado', voiceId: 'local' });
    assert.equal(queue.isMuted, true);
    assert.equal(queue.queue.length, 0);
    queue.mute(false);
  } finally {
    global.Audio = origAudio;
    global.window = origWindow;
    global.SpeechSynthesisUtterance = origUtterance;
  }
});

test('TTSQueue: fallback local antes de playbackStarted, SIN doble voz si falla después de playbackStarted, y espaciado de 40ms en synth.cancel()', async () => {
  const origAudio = global.Audio;
  const origWindow = global.window;
  const origUtterance = global.SpeechSynthesisUtterance;
  const origWarn = console.warn;
  console.warn = () => {};

  const speechEnv = createFakeSpeechEnv();
  global.window = { speechSynthesis: speechEnv.speechSynthesis };
  global.SpeechSynthesisUtterance = speechEnv.FakeUtterance;

  try {
    // 1. Fish falla en síntesis (antes de playbackStarted) -> debe caer a voz local
    const q1 = new TTSQueue({
      fishSynthesizer: async () => ({ ok: false, error: 'Quota exceeded' })
    });
    q1.enqueue({ text: 'Fallback esperado', voiceId: 'fish:47d00a02c75f47b7877fe925ab66b5f2', voiceLanguage: 'es-ES' });
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(speechEnv.spoken.length, 1);
    assert.equal(speechEnv.spoken[0].text, 'Fallback esperado');

    // 2. Fish empieza a reproducir (playing ya ocurrió) y luego emite error -> NO debe hablar dos veces
    const { FakeAudio } = createFakeAudioEnv({
      onPlay(audio) {
        setTimeout(() => {
          audio.dispatchEvent({ type: 'playing' });
          audio.currentTime = 0.5;
          setTimeout(() => audio.dispatchEvent({ type: 'error' }), 5);
        }, 2);
        return Promise.resolve();
      }
    });
    global.Audio = FakeAudio;

    const q2 = new TTSQueue({
      fishSynthesizer: async () => ({ ok: true, audioBase64: Buffer.from('mp3').toString('base64') })
    });
    q2.enqueue({ text: 'Sin doble voz', voiceId: 'fish:47d00a02c75f47b7877fe925ab66b5f2' });
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(speechEnv.spoken.length, 1, 'No debe hacer fallback local tras haber iniciado la reproducción');

    // 3. Espaciado mínimo de 40ms entre synth.cancel() y el siguiente synth.speak()
    speechEnv.speechSynthesis.speaking = true;
    const q3 = new TTSQueue();
    q3.enqueue({ text: 'Tras cancelacion', voiceId: 'local' });
    await new Promise((r) => setTimeout(r, 90));
    const lastEntry = speechEnv.speakTimes[speechEnv.speakTimes.length - 1];
    assert.equal(lastEntry.text, 'Tras cancelacion');
    assert.ok(speechEnv.getCancelCount() >= 1);
    assert.ok(lastEntry.sinceCancel >= 30, `Debe esperar ~40ms tras cancel(), esperó ${lastEntry.sinceCancel}ms`);

    // 4. Legacy google:* cae limpiamente a voz local sin error
    q3.enqueue({ text: 'Legacy google', voiceProvider: 'google', voiceId: 'google:es-MX' });
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(speechEnv.spoken[speechEnv.spoken.length - 1].text, 'Legacy google');
  } finally {
    console.warn = origWarn;
    global.Audio = origAudio;
    global.window = origWindow;
    global.SpeechSynthesisUtterance = origUtterance;
  }
});

test('FishAudioService: voces curadas (incl. Babidi), validación de key, listado/filtrado, caché memoria+disco, timeout 8s, errores HTTP y clearCache', async () => {
  const dir = makeTempDir();
  try {
    // Babidi presente y recomendada
    const babidi = CURATED_FISH_VOICES.find((v) => v.referenceId === '47d00a02c75f47b7877fe925ab66b5f2');
    assert.ok(babidi);
    assert.equal(babidi.name, 'Babidi');
    assert.equal(babidi.recommended, true);
    assert.equal(extractFishReferenceId('fish:47d00a02c75f47b7877fe925ab66b5f2'), '47d00a02c75f47b7877fe925ab66b5f2');
    assert.equal(extractFishReferenceId('bad'), '');

    let fetchCount = 0;
    let nextMode = 'ok';
    const fakeFetch = async (url, init = {}) => {
      fetchCount += 1;
      const strUrl = String(url);

      if (strUrl.includes('/wallet/self/api-credit')) {
        if (nextMode === '401') return { ok: false, status: 401, json: async () => ({}) };
        return { ok: true, status: 200, json: async () => ({ credit: 12.5 }) };
      }

      if (strUrl.includes('/model')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            total: 2,
            items: [
              { _id: '47d00a02c75f47b7877fe925ab66b5f2', title: 'Babidi API Dup', languages: ['es'], tags: ['anime'] },
              { _id: 'abcdef1234567890', title: 'Narrador Épico', languages: ['es'], tags: ['character-voice'] }
            ]
          })
        };
      }

      if (strUrl.includes('/v1/tts')) {
        if (nextMode === '401') return { ok: false, status: 401 };
        if (nextMode === '402') return { ok: false, status: 402 };
        if (nextMode === '429') return { ok: false, status: 429 };
        if (nextMode === 'json') {
          return { ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), arrayBuffer: async () => new ArrayBuffer(2) };
        }
        if (nextMode === 'timeout') {
          return new Promise((_res, rej) => {
            const keepAlive = setTimeout(() => rej(new Error('Keepalive expired without AbortSignal')), 2000);
            init.signal?.addEventListener('abort', () => {
              clearTimeout(keepAlive);
              rej(new Error('The operation was aborted due to timeout'));
            });
          });
        }
        const buf = Buffer.from('FAKE_MP3_BINARY_CONTENT');
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'audio/mpeg' }),
          arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
        };
      }
      return { ok: false, status: 404 };
    };

    const service = new FishAudioService({
      userDataDir: dir,
      fetchImpl: fakeFetch,
      synthesizeTimeoutMs: 80,
      logger: { warn() {} }
    });

    // testApiKey
    assert.equal((await service.testApiKey('')).code, 'MISSING_API_KEY');
    nextMode = '401';
    assert.equal((await service.testApiKey('bad-key')).code, 'INVALID_API_KEY');
    nextMode = 'ok';
    const keyOk = await service.testApiKey('good-key');
    assert.equal(keyOk.ok, true);
    assert.equal(keyOk.valid, true);
    assert.equal(keyOk.credit, 12.5);

    // listVoices sin API key -> curadas + needsApiKey; self sin key -> error
    const noKeyList = await service.listVoices({ language: 'es' });
    assert.equal(noKeyList.ok, true);
    assert.equal(noKeyList.needsApiKey, true);
    assert.ok(noKeyList.voices.length > 0);

    const selfNoKey = await service.listVoices({ category: 'self' });
    assert.equal(selfNoKey.ok, false);

    // listVoices con API key -> mezcla sin duplicar Babidi
    const apiList = await service.listVoices({ apiKey: 'good-key', category: 'characters', language: 'es' });
    assert.equal(apiList.ok, true);
    assert.equal(apiList.source, 'api+curated');
    const babidiMatches = apiList.voices.filter((v) => v.referenceId === '47d00a02c75f47b7877fe925ab66b5f2');
    assert.equal(babidiMatches.length, 1);
    assert.ok(apiList.voices.some((v) => v.referenceId === 'abcdef1234567890'));

    // synthesize: miss -> memory hit -> disk hit en nueva instancia
    fetchCount = 0;
    const [p1, p2] = await Promise.all([
      service.synthesize({ apiKey: 'good-key', text: 'Hola TikTato', referenceId: '47d00a02c75f47b7877fe925ab66b5f2' }),
      service.synthesize({ apiKey: 'good-key', text: 'Hola TikTato', referenceId: '47d00a02c75f47b7877fe925ab66b5f2' })
    ]);
    assert.equal(fetchCount, 1, 'Peticiones concurrentes idénticas deben deduplicarse en vuelo');
    assert.equal(p1.ok, true);
    assert.equal(p1.cached, false);
    assert.equal(p2.audioBase64, p1.audioBase64);

    const memHit = await service.synthesize({ apiKey: 'good-key', text: 'Hola TikTato', referenceId: '47d00a02c75f47b7877fe925ab66b5f2' });
    assert.equal(memHit.cached, 'memory');
    assert.equal(fetchCount, 1);

    await service.flushDiskCache();
    const secondService = new FishAudioService({ userDataDir: dir, fetchImpl: fakeFetch, logger: { warn() {} } });
    const diskHit = await secondService.synthesize({ apiKey: 'good-key', text: 'Hola TikTato', referenceId: '47d00a02c75f47b7877fe925ab66b5f2' });
    assert.equal(diskHit.cached, 'disk');
    assert.equal(fetchCount, 1);

    // Errores HTTP 401, 402, 429, JSON inesperado y timeout
    for (const [mode, expectedCode] of [
      ['401', 'INVALID_API_KEY'],
      ['402', 'QUOTA_OR_RATE_LIMIT'],
      ['429', 'QUOTA_OR_RATE_LIMIT'],
      ['json', 'UNEXPECTED_JSON'],
      ['timeout', 'NETWORK_ERROR']
    ]) {
      nextMode = mode;
      const res = await service.synthesize({
        apiKey: 'good-key',
        text: `Error test ${mode}`,
        referenceId: '47d00a02c75f47b7877fe925ab66b5f2'
      });
      assert.equal(res.ok, false);
      assert.equal(res.code, expectedCode, `Modo ${mode} debe retornar ${expectedCode}`);
    }

    // clearCache limpia memoria y disco
    const beforeStats = await service.getCacheStats();
    assert.ok(beforeStats.memoryEntries > 0 && beforeStats.diskEntries > 0);
    await service.clearCache();
    const afterStats = await service.getCacheStats();
    assert.equal(afterStats.memoryEntries, 0);
    assert.equal(afterStats.diskEntries, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('módulos ESM de navegador dist-app/shared/{audio-engine,tts-engine,utils}.js importan y funcionan limpiamente', async () => {
  const audioMod = await import('../dist-app/shared/audio-engine.js');
  const ttsMod = await import('../dist-app/shared/tts-engine.js');
  const utilsMod = await import('../dist-app/shared/utils.js');

  assert.equal(typeof audioMod.SoundEngine, 'function');
  assert.equal(audioMod.BUILTIN_SOUNDS.length, 6);
  assert.equal(typeof ttsMod.TTSQueue, 'function');
  assert.equal(typeof ttsMod.filterTtsText, 'function');
  assert.equal(typeof ttsMod.shouldReadChatMessage, 'function');
  assert.equal(utilsMod.isSafeImageUrl('/assets/jar-back.svg'), true);
  assert.equal(utilsMod.isSafeImageUrl('javascript:alert(1)'), false);
});

