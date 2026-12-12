const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');

const { IPC_CHANNELS } = require('../dist-app/lib/ipc.cjs');
const { createLogger, MAX_LOG_BYTES, safeString } = require('../dist-app/lib/logger.cjs');
const helpers = require('../dist-app/lib/renderer-helpers.cjs');

const ROOT = path.resolve(__dirname, '..');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function collectFiles(dir, result = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectFiles(full, result);
    else result.push(full);
  }
  return result;
}

test('auditoría de rutas runtime en dist-app/, empaquetado en package.json y sintaxis de todos los bundles', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.main, 'dist-app/main/index.cjs');
  assert.equal('electron-log' in (pkg.dependencies || {}), false, 'electron-log debe estar eliminado');

  // Rutas relativas exactas desde dist-app/main/index.cjs
  const mainDir = path.join(ROOT, 'dist-app', 'main');
  const distAppDir = path.resolve(mainDir, '..');
  const appRootDir = path.resolve(mainDir, '..', '..');

  const requiredRuntimePaths = [
    path.join(mainDir, 'index.cjs'),
    path.join(distAppDir, 'preload', 'main.cjs'),
    path.join(distAppDir, 'preload', 'studio.cjs'),
    path.join(distAppDir, 'renderer', 'index.html'),
    path.join(distAppDir, 'renderer', 'styles.css'),
    path.join(distAppDir, 'renderer', 'theme-init.js'),
    path.join(distAppDir, 'renderer', 'app.js'),
    path.join(distAppDir, 'renderer', 'assets', 'logo.png'),
    path.join(distAppDir, 'renderer', 'assets', 'fonts', 'fredoka-400.ttf'),
    path.join(distAppDir, 'renderer', 'assets', 'fonts', 'nunito-400.ttf'),
    path.join(distAppDir, 'overlay', 'index.html'),
    path.join(distAppDir, 'overlay', 'overlay.css'),
    path.join(distAppDir, 'overlay', 'overlay.js'),
    path.join(distAppDir, 'overlay', 'jar.html'),
    path.join(distAppDir, 'overlay', 'jar.css'),
    path.join(distAppDir, 'overlay', 'jar.js'),
    path.join(distAppDir, 'overlay', 'matter.min.js'),
    path.join(distAppDir, 'overlay', 'assets', 'jar-back.svg'),
    path.join(distAppDir, 'overlay', 'assets', 'jar-front.svg'),
    path.join(distAppDir, 'overlay', 'assets', 'coin-icon.svg'),
    path.join(distAppDir, 'overlay', 'assets', 'first.svg'),
    path.join(distAppDir, 'overlay', 'assets', 'second.svg'),
    path.join(distAppDir, 'overlay', 'assets', 'third.svg'),
    path.join(distAppDir, 'shared', 'audio-engine.js'),
    path.join(distAppDir, 'shared', 'tts-engine.js'),
    path.join(distAppDir, 'shared', 'utils.js'),
    path.join(appRootDir, 'build', 'icon.png'),
    path.join(appRootDir, 'build', 'icon.ico'),
    path.join(appRootDir, 'LICENSE'),
    path.join(appRootDir, 'package.json')
  ];

  for (const filePath of requiredRuntimePaths) {
    assert.equal(fs.existsSync(filePath), true, `Falta archivo runtime requerido: ${path.relative(ROOT, filePath)}`);
  }

  // Todos los assets estáticos viven ya dentro de src/ (cero dependencia de carpetas legacy)
  for (const srcAsset of [
    'src/renderer/assets/logo.png',
    'src/renderer/assets/fonts/fredoka-400.ttf',
    'src/renderer/assets/fonts/nunito-400.ttf',
    'src/overlay/matter.min.js',
    'src/overlay/assets/jar-back.svg',
    'src/overlay/assets/jar-front.svg',
    'src/overlay/assets/coin-icon.svg',
    'src/overlay/assets/first.svg',
    'src/overlay/assets/second.svg',
    'src/overlay/assets/third.svg'
  ]) {
    assert.equal(fs.existsSync(path.join(ROOT, srcAsset)), true, `Falta asset fuente en src/: ${srcAsset}`);
  }

  // build.files incluye todos los árboles de dist-app necesarios y excluye dist-app/lib y src
  const buildFiles = pkg.build?.files || [];
  for (const expectedPattern of [
    'dist-app/main/**/*',
    'dist-app/preload/**/*',
    'dist-app/renderer/**/*',
    'dist-app/overlay/**/*',
    'dist-app/shared/**/*',
    'build/icon.png',
    'LICENSE',
    'package.json',
    '!dist-app/lib/**/*',
    '!src/**/*',
    '!tests/**/*'
  ]) {
    assert.ok(buildFiles.includes(expectedPattern), `build.files debe contener ${expectedPattern}`);
  }

  // Comprobación real de sintaxis JS en bundles browser ESM, IIFE y Node CJS
  for (const esmBundle of [
    'dist-app/renderer/app.js',
    'dist-app/overlay/overlay.js',
    'dist-app/overlay/jar.js',
    'dist-app/shared/audio-engine.js',
    'dist-app/shared/tts-engine.js',
    'dist-app/shared/utils.js'
  ]) {
    const code = fs.readFileSync(path.join(ROOT, esmBundle), 'utf8');
    execFileSync(process.execPath, ['--input-type=module', '--check'], {
      input: code,
      stdio: ['pipe', 'pipe', 'pipe']
    });
  }
  for (const scriptBundle of [
    'dist-app/renderer/theme-init.js',
    'dist-app/main/index.cjs',
    'dist-app/preload/main.cjs',
    'dist-app/preload/studio.cjs'
  ]) {
    execFileSync(process.execPath, ['--check', path.join(ROOT, scriptBundle)], {
      stdio: ['pipe', 'pipe', 'pipe']
    });
  }
});

test('auditoría de limpieza: cero referencias a overlay.title, jar.title, leaderboardDisplayFormat, showRecentGifts o #liveBadge en src/', () => {
  const srcFiles = collectFiles(path.join(ROOT, 'src'));
  const forbidden = ['overlay.title', 'jar.title', 'leaderboardDisplayFormat', 'showRecentGifts', 'liveBadge'];

  for (const filePath of srcFiles) {
    const content = fs.readFileSync(filePath, 'utf8');
    for (const token of forbidden) {
      assert.equal(
        content.includes(token),
        false,
        `Identificador legacy prohibido "${token}" encontrado en ${path.relative(ROOT, filePath)}`
      );
    }
  }
});

test('contrato IPC_CHANNELS: todos los canales son únicos y están conectados en main/preload/updater', () => {
  const keys = Object.keys(IPC_CHANNELS);
  const values = Object.values(IPC_CHANNELS);
  assert.ok(keys.length >= 38);
  assert.equal(new Set(values).size, values.length, 'Los nombres de canal IPC no deben duplicarse');

  const mainSrc = fs.readFileSync(path.join(ROOT, 'src', 'main', 'index.ts'), 'utf8');
  const updaterSrc = fs.readFileSync(path.join(ROOT, 'src', 'main', 'updater.ts'), 'utf8');
  const preloadMainSrc = fs.readFileSync(path.join(ROOT, 'src', 'preload', 'main.ts'), 'utf8');
  const preloadStudioSrc = fs.readFileSync(path.join(ROOT, 'src', 'preload', 'studio.ts'), 'utf8');
  const combinedMain = `${mainSrc}\n${updaterSrc}`;
  const combinedPreload = `${preloadMainSrc}\n${preloadStudioSrc}`;

  for (const key of keys) {
    assert.ok(combinedMain.includes(`IPC_CHANNELS.${key}`), `IPC_CHANNELS.${key} falta en src/main/`);
    if (key !== 'JAR_CLOSE_STUDIO') {
      assert.ok(combinedPreload.includes(`IPC_CHANNELS.${key}`), `IPC_CHANNELS.${key} falta en src/preload/`);
    }
  }
});

test('logger: escritura con búfer + flush(), flushSync(), rotación >2MB y safeString seguro', async () => {
  const dir = makeTempDir('tiktato-logger-');
  const origLog = console.log;
  const origWarn = console.warn;
  const origError = console.error;
  console.log = () => {};
  console.warn = () => {};
  console.error = () => {};

  try {
    const circular = {};
    circular.self = circular;
    assert.equal(typeof safeString(circular), 'string');
    assert.match(safeString(new Error('boom')), /boom/);

    const logger = createLogger(dir);
    assert.equal(logger.logFile, path.join(dir, 'logs', 'tiktato.log'));

    logger.info('linea uno', { ok: true });
    logger.debug('solo archivo');
    await logger.flush();

    let content = fs.readFileSync(logger.logFile, 'utf8');
    assert.match(content, /\[INFO\] linea uno \{"ok":true\}/);
    assert.match(content, /\[DEBUG\] solo archivo/);

    // flushSync inmediato
    logger.error('crash fatal');
    logger.flushSync();
    content = fs.readFileSync(logger.logFile, 'utf8');
    assert.match(content, /\[ERROR\] crash fatal/);

    // Rotación al superar MAX_LOG_BYTES (2MB)
    fs.writeFileSync(logger.logFile, 'x'.repeat(MAX_LOG_BYTES + 128), 'utf8');
    const rotatedLogger = createLogger(dir);
    rotatedLogger.info('post rotacion');
    rotatedLogger.flushSync();

    const oldLog = path.join(dir, 'logs', 'tiktato.old.log');
    assert.equal(fs.existsSync(oldLog), true);
    assert.ok(fs.statSync(oldLog).size > MAX_LOG_BYTES);
    assert.match(fs.readFileSync(rotatedLogger.logFile, 'utf8'), /post rotacion/);
  } finally {
    console.log = origLog;
    console.warn = origWarn;
    console.error = origError;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('updater: desactivado si no empaquetada o portable, usa logger unificado y protege install()', () => {
  const updaterPath = require.resolve('../dist-app/lib/updater.cjs');
  const origLoad = Module._load;
  const origPortable = process.env.PORTABLE_EXECUTABLE_DIR;

  let isPackaged = false;
  let quitAndInstallCalled = 0;
  let fakeAutoUpdater = null;

  function loadFreshUpdater() {
    delete require.cache[updaterPath];
    fakeAutoUpdater = Object.assign(new EventEmitter(), {
      logger: null,
      autoDownload: true,
      autoInstallOnAppQuit: false,
      checkForUpdates: () => Promise.resolve({ updateInfo: { version: '2.1.0' } }),
      downloadUpdate: () => Promise.resolve([]),
      quitAndInstall: () => {
        quitAndInstallCalled += 1;
      }
    });
    return require(updaterPath).setupAutoUpdater;
  }

  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === 'electron') {
      return { app: { get isPackaged() { return isPackaged; } } };
    }
    if (request === 'electron-updater') {
      return { autoUpdater: fakeAutoUpdater };
    }
    return origLoad.call(this, request, parent, isMain);
  };

  try {
    const fakeLogger = { info() {}, warn() {}, error() {}, debug() {}, flush: async () => {}, flushSync() {}, logFile: '' };

    // 1. No empaquetada -> null
    isPackaged = false;
    delete process.env.PORTABLE_EXECUTABLE_DIR;
    let setupAutoUpdater = loadFreshUpdater();
    assert.equal(setupAutoUpdater({ getMainWindow: () => null, logger: fakeLogger }), null);
    assert.equal(fakeAutoUpdater.logger, fakeLogger);

    // 2. Empaquetada pero portable -> null
    isPackaged = true;
    process.env.PORTABLE_EXECUTABLE_DIR = 'C:\\Portable\\TikTato';
    setupAutoUpdater = loadFreshUpdater();
    assert.equal(setupAutoUpdater({ getMainWindow: () => null, logger: fakeLogger }), null);

    // 3. Empaquetada e instalada -> emite eventos y protege install() hasta update-downloaded
    delete process.env.PORTABLE_EXECUTABLE_DIR;
    const sent = [];
    const fakeWin = {
      isDestroyed: () => false,
      webContents: { send: (channel, payload) => sent.push({ channel, payload }) }
    };
    setupAutoUpdater = loadFreshUpdater();
    const api = setupAutoUpdater({ getMainWindow: () => fakeWin, logger: fakeLogger });
    assert.ok(api);
    assert.equal(fakeAutoUpdater.autoDownload, false);
    assert.equal(fakeAutoUpdater.autoInstallOnAppQuit, true);
    assert.equal(fakeAutoUpdater.logger, fakeLogger);

    // install() antes de descargar -> error controlado
    const premature = api.install();
    assert.equal(premature.ok, false);
    assert.equal(api.isUpdaterQuitting(), false);

    fakeAutoUpdater.emit('checking-for-update');
    fakeAutoUpdater.emit('update-available', { version: '2.1.0', releaseNotes: 'Notas' });
    fakeAutoUpdater.emit('download-progress', { percent: 55 });
    fakeAutoUpdater.emit('update-downloaded', { version: '2.1.0' });

    assert.deepEqual(
      sent.map((m) => m.payload.status),
      ['checking', 'available', 'downloading', 'ready']
    );
    assert.equal(sent[0].channel, IPC_CHANNELS.ON_UPDATE_STATUS);

    const readyInstall = api.install();
    assert.equal(readyInstall.ok, true);
    assert.equal(api.isUpdaterQuitting(), true);

    return new Promise((resolve) => {
      setImmediate(() => {
        assert.equal(quitAndInstallCalled, 1);
        resolve();
      });
    });
  } finally {
    Module._load = origLoad;
    delete require.cache[updaterPath];
    if (origPortable === undefined) delete process.env.PORTABLE_EXECUTABLE_DIR;
    else process.env.PORTABLE_EXECUTABLE_DIR = origPortable;
  }
});

test('renderer-helpers: Fish Audio ★ favoritas (alta/baja/dedup/tope 100/offline), parseFishReferenceInput y proveedores', () => {
  const babidi = {
    referenceId: '47d00a02c75f47b7877fe925ab66b5f2',
    name: 'Babidi',
    category: 'characters',
    languages: ['es'],
    description: 'Voz clásica'
  };

  let res = helpers.toggleFishFavorite([], babidi);
  assert.equal(res.added, true);
  assert.equal(res.favorites.length, 1);
  assert.equal(helpers.isFishVoiceFavorited(res.favorites, babidi.referenceId), true);

  // Toggling de nuevo la quita
  res = helpers.toggleFishFavorite(res.favorites, babidi);
  assert.equal(res.added, false);
  assert.equal(res.favorites.length, 0);
  assert.equal(helpers.isFishVoiceFavorited(res.favorites, babidi.referenceId), false);

  // Listado offline con búsqueda e idioma
  const offlineFavs = [
    babidi,
    { referenceId: 'abcdef1234567890', name: 'English Hero', languages: ['en'], description: 'Hero voice' }
  ];
  assert.equal(helpers.favoritesToFishVoices(offlineFavs, '', 'es').length, 1);
  assert.equal(helpers.favoritesToFishVoices(offlineFavs, '', '').length, 2);
  assert.equal(helpers.favoritesToFishVoices(offlineFavs, 'hero', '').length, 1);

  // Tope de 100 favoritas
  let many = [];
  for (let i = 0; i < 105; i += 1) {
    many = helpers.toggleFishFavorite(many, { referenceId: `fav_ref_${String(i).padStart(5, '0')}`, name: `V${i}` }).favorites;
  }
  assert.equal(many.length, helpers.MAX_FISH_FAVORITES);

  // Parseo de URL/ID de Fish Audio
  assert.equal(
    helpers.parseFishReferenceInput('https://fish.audio/es/m/47d00a02c75f47b7877fe925ab66b5f2'),
    '47d00a02c75f47b7877fe925ab66b5f2'
  );
  assert.equal(
    helpers.parseFishReferenceInput('https://fish.audio/app?modelId=47d00a02c75f47b7877fe925ab66b5f2'),
    '47d00a02c75f47b7877fe925ab66b5f2'
  );
  assert.equal(
    helpers.parseFishReferenceInput('fish:47d00a02c75f47b7877fe925ab66b5f2'),
    '47d00a02c75f47b7877fe925ab66b5f2'
  );
  assert.equal(helpers.parseFishReferenceInput('short'), '');
  assert.equal(helpers.parseFishReferenceInput('https://evil.example/foo'), '');

  // Proveedor TTS y migración google:*
  assert.equal(helpers.getResolvedTtsProvider({ voiceProvider: 'fish' }), 'fish');
  assert.equal(helpers.getResolvedTtsProvider({ voiceId: 'fish:47d00a02c75f47b7877fe925ab66b5f2' }), 'fish');
  assert.equal(helpers.getResolvedTtsProvider({ voiceId: 'google:es-ES' }), 'local');
  assert.equal(helpers.getResolvedVoiceId({ voiceId: 'google:es-ES' }), 'local');
});

test('renderer-helpers: máquina de estados de conexión, reglas de catálogo, tema y safeRendererImageUrl', () => {
  // Estados de conexión
  const disc = helpers.deriveConnectionUiState({ state: 'disconnected', message: 'Sin conexión' });
  assert.equal(disc.kind, 'disconnected');
  assert.equal(disc.disableConnect, false);
  assert.equal(disc.canDisconnect, false);

  const conn = helpers.deriveConnectionUiState({ state: 'connected', message: 'Conectado' });
  assert.equal(conn.kind, 'connected');
  assert.equal(conn.disableConnect, true);
  assert.equal(conn.canDisconnect, true);

  const reconn = helpers.deriveConnectionUiState({
    state: 'connecting',
    reconnecting: true,
    message: 'Buscando directo... reintentando en 15s'
  });
  assert.equal(reconn.kind, 'connecting');
  assert.equal(reconn.label, 'Buscando…');
  assert.equal(reconn.disableConnect, true);
  assert.match(reconn.message, /reintentando/);

  const err = helpers.deriveConnectionUiState({ state: 'error', message: 'Ese usuario no está en directo' });
  assert.equal(err.kind, 'error');
  assert.equal(err.disableConnect, false);
  assert.equal(err.canDisconnect, true);
  assert.equal(err.message, 'Ese usuario no está en directo');

  // Reglas y destacados
  const gifts = [
    { id: '5655', name: 'Rosa', nameEn: 'Rose', coins: 1, popular: true, imageUrl: '' },
    { id: '11046', name: 'Galaxia', nameEn: 'Galaxy', coins: 1000, popular: true, imageUrl: '' }
  ];
  const rules = [
    { id: 'r_rose', eventType: 'gift', giftId: '5655', giftName: 'Rosa', minCoins: 1, soundId: 'builtin:sparkle', volume: 1, cooldownSeconds: 0, enabled: true, order: 0 },
    { id: 'r_gen', eventType: 'gift', giftName: '', minCoins: 1, soundId: 'builtin:coin', volume: 1, cooldownSeconds: 0, enabled: true, order: 1 },
    { id: 'r_sub', eventType: 'subscribe', giftName: '', minCoins: 0, soundId: 'builtin:horn', volume: 1, cooldownSeconds: 0, enabled: true, order: 2 }
  ];
  assert.equal(helpers.findRuleForCatalogGift(rules, gifts[0])?.id, 'r_rose');
  assert.equal(helpers.findRuleForCatalogGift(rules, gifts[1]), null);
  assert.equal(helpers.getExtraGeneralRules(rules).map((r) => r.id).join(','), 'r_sub');
  assert.ok(helpers.getFeaturedGiftsWithConfigured(gifts, rules).some((g) => g.id === '5655'));

  // Resolución de tema (día vs noche 20:00..07:00)
  assert.equal(helpers.resolveThemePreference('light', new Date(2026, 0, 1, 23, 0)), 'light');
  assert.equal(helpers.resolveThemePreference('dark', new Date(2026, 0, 1, 12, 0)), 'dark');
  assert.equal(helpers.resolveThemePreference('auto', new Date(2026, 0, 1, 12, 0)), 'light');
  assert.equal(helpers.resolveThemePreference('auto', new Date(2026, 0, 1, 22, 0)), 'dark');
  assert.equal(helpers.resolveThemePreference('auto', new Date(2026, 0, 1, 5, 0)), 'dark');

  // safeRendererImageUrl
  assert.equal(helpers.safeRendererImageUrl('assets/logo.png'), 'assets/logo.png');
  assert.equal(helpers.safeRendererImageUrl('https://cdn.example/img.webp'), 'https://cdn.example/img.webp');
  assert.equal(helpers.safeRendererImageUrl('http://127.0.0.1:3477/assets/a.svg'), 'http://127.0.0.1:3477/assets/a.svg');
  assert.equal(helpers.safeRendererImageUrl('javascript:alert(1)'), '');
  assert.equal(helpers.safeRendererImageUrl('http://evil.example/a.png'), '');
  assert.equal(helpers.safeRendererImageUrl('../secret.png'), '');
  assert.equal(helpers.safeRendererImageUrl('//evil.example/x.png'), '');
  assert.equal(helpers.safeRendererImageUrl('assets\\..\\secret.png'), '');
});
