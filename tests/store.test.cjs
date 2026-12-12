const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const store = require('../dist-app/lib/store.cjs');

function makeTempDir(prefix = 'tiktato-store-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('createDefaultConfig y normalizeConfig producen v2 limpio sin campos legacy muertos', () => {
  const defaults = store.createDefaultConfig();
  assert.equal(defaults.version, store.CONFIG_VERSION);
  assert.equal(defaults.version, 2);
  assert.equal(defaults.theme, 'auto');
  assert.equal(defaults.soundsPlayEveryStreak, true);
  assert.equal(defaults.tts.voiceProvider, 'local');
  assert.equal(defaults.tts.voiceId, 'local');
  assert.equal(defaults.tts.giftsEnabled, false);
  assert.deepEqual(defaults.tts.fishFavoriteVoices, []);
  assert.equal(defaults.rules.length, 3);
  assert.equal('title' in defaults.overlay, false);
  assert.equal('title' in defaults.jar, false);
  assert.equal('leaderboardDisplayFormat' in defaults.jar, false);
  assert.equal('showRecentGifts' in defaults.jar, false);

  const normalized = store.normalizeConfig({
    username: '  @StreamerPro  ',
    masterVolume: 5,
    theme: 'invalid-theme',
    overlay: {
      port: 80,
      accent: 'not-a-color',
      position: 'top',
      durationMs: 100,
      title: 'Título legacy que debe ignorarse'
    },
    jar: {
      goalCoins: 0,
      title: 'Frasco legacy',
      leaderboardDisplayFormat: 'compact',
      showRecentGifts: true,
      currentCoins: 999,
      scale: 9,
      giftScale: 0.01,
      numberOfRanks: 'top10'
    },
    tts: {
      voiceId: 'google:es-ES',
      voiceProvider: 'unknown',
      volume: 2.5,
      maxChars: 10,
      minGifterLevel: 0,
      minMemberLevel: 999
    },
    sounds: { playEveryStreak: false }
  });

  assert.equal(normalized.username, 'StreamerPro');
  assert.equal(normalized.masterVolume, 1);
  assert.equal(normalized.theme, 'auto');
  assert.equal(normalized.overlay.port, 1024);
  assert.equal(normalized.overlay.position, 'top');
  assert.equal(normalized.overlay.durationMs, 1500);
  assert.equal('title' in normalized.overlay, false);

  assert.equal(normalized.jar.goalCoins, 1);
  assert.equal(normalized.jar.scale, 3);
  assert.equal(normalized.jar.giftScale, 0.1);
  assert.equal(normalized.jar.numberOfRanks, 'top10');
  assert.equal('title' in normalized.jar, false);
  assert.equal('leaderboardDisplayFormat' in normalized.jar, false);
  assert.equal('showRecentGifts' in normalized.jar, false);
  assert.equal('currentCoins' in normalized.jar, false);

  // Migración google:* -> local
  assert.equal(normalized.tts.voiceId, 'local');
  assert.equal(normalized.tts.voiceProvider, 'local');
  assert.equal(normalized.tts.volume, 1);
  assert.equal(normalized.tts.maxChars, 20);
  assert.equal(normalized.tts.minGifterLevel, 1);
  assert.equal(normalized.tts.minMemberLevel, 100);
  assert.equal(normalized.soundsPlayEveryStreak, false);
});

test('normalizeFishFavoriteVoices limpia prefijo fish:, deduplica, rechaza inválidos y limita a 100', () => {
  const input = [
    null,
    { referenceId: 'bad' }, // <4 chars
    { referenceId: 'bad id with spaces!' },
    { referenceId: 'fish:47d00a02c75f47b7877fe925ab66b5f2', name: 'Babidi', languages: ['ES', 'en'] },
    { referenceId: '47d00a02c75f47b7877fe925ab66b5f2', name: 'Babidi duplicado' }
  ];
  for (let i = 0; i < 120; i += 1) {
    input.push({ referenceId: `voice_ref_${String(i).padStart(4, '0')}`, name: `Voz ${i}` });
  }

  const normalized = store.normalizeFishFavoriteVoices(input);
  assert.equal(normalized.length, store.MAX_FISH_FAVORITE_VOICES);
  assert.equal(normalized.length, 100);
  assert.equal(normalized[0].referenceId, '47d00a02c75f47b7877fe925ab66b5f2');
  assert.equal(normalized[0].name, 'Babidi');
  assert.deepEqual(normalized[0].languages, ['es', 'en']);

  const uniqueIds = new Set(normalized.map((v) => v.referenceId));
  assert.equal(uniqueIds.size, 100);
});

test('migración v1 -> v2: loadConfig + loadJarState migra estado del frasco desde config.json a jar-state.json', () => {
  const dir = makeTempDir();
  try {
    const legacyConfig = {
      version: 1,
      username: 'mi_canal',
      overlay: { port: 3477, token: 'a'.repeat(48), title: 'Old Overlay Title' },
      jar: {
        goalCoins: 2500,
        title: 'Old Jar Title',
        currentCoins: 740,
        currentGifts: 19,
        topDonors: [
          { username: 'ana', displayName: 'Ana', avatarUrl: 'https://example.com/a.png', totalCoins: 500 },
          { username: 'luis', displayName: 'Luis', avatarUrl: '', totalCoins: 240 }
        ],
        recentGifts: [
          { name: 'Rosa', imageUrl: 'https://example.com/r.png', coins: 10, username: 'ana', at: '2026-01-01T00:00:00Z' }
        ]
      },
      tts: {
        voiceId: 'google:es-MX',
        fishFavoriteVoices: [{ referenceId: '47d00a02c75f47b7877fe925ab66b5f2', name: 'Babidi' }]
      }
    };
    fs.writeFileSync(store.configPath(dir), JSON.stringify(legacyConfig, null, 2), 'utf8');

    const cfg = store.loadConfig(dir);
    assert.equal(cfg.username, 'mi_canal');
    assert.equal(cfg.jar.goalCoins, 2500);
    assert.equal('currentCoins' in cfg.jar, false);
    assert.equal('title' in cfg.overlay, false);
    assert.equal('title' in cfg.jar, false);
    assert.equal(cfg.tts.voiceId, 'local');
    assert.equal(cfg.tts.fishFavoriteVoices.length, 1);

    const jarState = store.loadJarState(dir);
    assert.equal(jarState.currentCoins, 740);
    assert.equal(jarState.currentGifts, 19);
    assert.equal(jarState.topDonors.length, 2);
    assert.equal(jarState.topDonors[0].username, 'ana');
    assert.equal(jarState.recentGifts.length, 1);
    assert.equal(fs.existsSync(store.jarStatePath(dir)), true);

    // Una segunda carga lee directamente de jar-state.json incluso tras guardar config v2 limpia
    store.saveConfig(dir, cfg);
    const savedRawConfig = JSON.parse(fs.readFileSync(store.configPath(dir), 'utf8'));
    assert.equal('currentCoins' in savedRawConfig.jar, false);
    const reloadedJarState = store.loadJarState(dir);
    assert.equal(reloadedJarState.currentCoins, 740);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('saveConfig atómico y respaldo de archivos corruptos en loadConfig / loadJarState', () => {
  const dir = makeTempDir();
  try {
    fs.writeFileSync(store.configPath(dir), '{ corrupt json !!!', 'utf8');
    const recovered = store.loadConfig(dir);
    assert.equal(recovered.version, store.CONFIG_VERSION);
    const configBackups = fs.readdirSync(dir).filter((f) => f.startsWith('config.json.corrupt-'));
    assert.equal(configBackups.length, 1);

    fs.writeFileSync(store.jarStatePath(dir), '<<<broken>>>', 'utf8');
    const recoveredJar = store.loadJarState(dir);
    assert.equal(recoveredJar.currentCoins, 0);
    const jarBackups = fs.readdirSync(dir).filter((f) => f.startsWith('jar-state.json.corrupt-'));
    assert.equal(jarBackups.length, 1);

    // No deben quedar ficheros .tmp huérfanos
    const leftovers = fs.readdirSync(dir).filter((f) => f.endsWith('.tmp'));
    assert.deepEqual(leftovers, []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('scheduleSaveJarState debounced, flushJarStateSave inmediato y guardado asíncrono tras delay', async () => {
  const dir = makeTempDir();
  try {
    store.scheduleSaveJarState(dir, { currentCoins: 10, currentGifts: 1 }, { delayMs: 250, maxWaitMs: 1000 });
    store.scheduleSaveJarState(dir, { currentCoins: 25, currentGifts: 2 }, { delayMs: 250, maxWaitMs: 1000 });
    assert.equal(store.hasPendingJarStateSave(dir), true);

    const flushed = store.flushJarStateSave(dir);
    assert.equal(flushed.currentCoins, 25);
    assert.equal(store.hasPendingJarStateSave(dir), false);
    assert.equal(store.loadJarState(dir).currentCoins, 25);

    // Guardado asíncrono por temporizador
    store.scheduleSaveJarState(dir, { currentCoins: 88, currentGifts: 5 }, { delayMs: 30, maxWaitMs: 100 });
    assert.equal(store.hasPendingJarStateSave(dir), true);
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.equal(store.hasPendingJarStateSave(dir), false);
    assert.equal(store.loadJarState(dir).currentCoins, 88);
  } finally {
    store.flushJarStateSave(dir);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('shouldPassJarFilter filtra por allGifts, minimumValue y selectedGifts (ID y nombre)', () => {
  const rose = { type: 'gift', giftId: '5655', giftName: 'Rosa', coins: 1, coinsPerGift: 1, repeatCount: 1 };
  const combo = { type: 'gift', giftId: '5655', giftName: 'Rosa', coins: 20, coinsPerGift: 1, repeatCount: 20 };
  const galaxy = { type: 'gift', giftId: '11046', giftName: 'Galaxia', coins: 1000, coinsPerGift: 1000, repeatCount: 1 };
  const chat = { type: 'chat', comment: 'hola' };

  assert.equal(store.shouldPassJarFilter({ giftType: 'allGifts' }, rose), true);
  assert.equal(store.shouldPassJarFilter({ giftType: 'allGifts' }, chat), false);

  assert.equal(store.shouldPassJarFilter({ giftType: 'minimumValue', minimumValue: 10 }, rose), false);
  assert.equal(store.shouldPassJarFilter({ giftType: 'minimumValue', minimumValue: 10 }, combo), true);
  assert.equal(store.shouldPassJarFilter({ giftType: 'minimumValue', minimumValue: 500 }, galaxy), true);

  assert.equal(
    store.shouldPassJarFilter({ giftType: 'selectedGifts', selectedGifts: ['11046'] }, galaxy),
    true
  );
  assert.equal(
    store.shouldPassJarFilter({ giftType: 'selectedGifts', selectedGifts: ['11046'] }, rose),
    false
  );
  assert.equal(
    store.shouldPassJarFilter({ giftType: 'selectedGifts', selectedGifts: ['rosa'] }, rose),
    true
  );
});

test('updateTopDonorsList acumula sin distinguir mayúsculas, ordena y limita a 20 donantes', () => {
  let donors = [];
  for (let i = 1; i <= 25; i += 1) {
    donors = store.updateTopDonorsList(donors, {
      username: `user_${i}`,
      displayName: `User ${i}`,
      avatarUrl: `https://example.com/${i}.png`,
      coins: i * 10
    });
  }
  assert.equal(donors.length, 20);
  assert.equal(donors[0].username, 'user_25');
  assert.equal(donors[0].totalCoins, 250);

  // Acumulación case-insensitive sobre user_20 (200 + 500 = 700 -> sube al #1)
  donors = store.updateTopDonorsList(donors, {
    username: 'USER_20',
    displayName: 'User 20 VIP',
    coins: 500
  });
  assert.equal(donors[0].username, 'user_20');
  assert.equal(donors[0].displayName, 'User 20 VIP');
  assert.equal(donors[0].totalCoins, 700);

  // Ignora moneda 0 o username vacío
  const unchanged = store.updateTopDonorsList(donors, { username: 'user_20', coins: 0 });
  assert.equal(unchanged[0].totalCoins, 700);
});

test('buildPublicConfig y buildPublicJar ocultan secretos y proyectan estado público', () => {
  const cfg = store.createDefaultConfig();
  cfg.sessionIdEncrypted = 'enc:secret';
  cfg.fishApiKeyEncrypted = 'enc:fishkey';
  cfg.jar.goalCoins = 500;

  const pub = store.buildPublicConfig(
    cfg,
    { currentCoins: 500, currentGifts: 10, topDonors: [], recentGifts: [] },
    { overlayUrl: 'http://127.0.0.1:3477/overlay?token=abc', encryptionAvailable: true }
  );

  assert.equal(pub.hasSession, true);
  assert.equal(pub.hasFishApiKey, true);
  assert.equal(pub.encryptionAvailable, true);
  assert.equal('sessionIdEncrypted' in pub, false);
  assert.equal('fishApiKeyEncrypted' in pub, false);
  assert.equal('token' in pub.overlay, false);
  assert.equal(pub.jar.percent, 100);
  assert.equal(pub.jar.completed, true);
});

test('importSoundAsync y deleteSoundFile validan extensiones, copian y borran archivos de audio', async () => {
  const dir = makeTempDir();
  try {
    const validMp3 = path.join(dir, 'mi-alerta.mp3');
    fs.writeFileSync(validMp3, Buffer.from('ID3-fake-mp3-data'));
    const imported = await store.importSoundAsync(dir, validMp3, 'Mi Alerta');

    assert.match(imported.id, /^sound_[a-f0-9]+$/);
    assert.equal(imported.name, 'Mi Alerta');
    assert.equal(imported.mime, 'audio/mpeg');
    assert.equal(imported.size, Buffer.byteLength('ID3-fake-mp3-data'));
    const storedPath = path.join(store.soundsDir(dir), imported.filename);
    assert.equal(fs.existsSync(storedPath), true);

    const invalidFile = path.join(dir, 'script.exe');
    fs.writeFileSync(invalidFile, 'MZ');
    await assert.rejects(() => store.importSoundAsync(dir, invalidFile), /Formato no compatible/);

    await assert.rejects(() => store.importSoundAsync(dir, dir), /no es válido/);

    store.deleteSoundFile(dir, imported);
    assert.equal(fs.existsSync(storedPath), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
