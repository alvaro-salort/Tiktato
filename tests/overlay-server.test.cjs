const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { WebSocket } = require('ws');

const { OverlayServer, tokenMatches, resolveCorsOrigin } = require('../dist-app/lib/overlay-server.cjs');

const ROOT = path.resolve(__dirname, '..');
const DIST_OVERLAY = path.join(ROOT, 'dist-app', 'overlay');
const DIST_SHARED = path.join(ROOT, 'dist-app', 'shared');
const TOKEN = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';

function httpRequest(port, reqPath, { method = 'GET', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { hostname: '127.0.0.1', port, path: reqPath, method, headers },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks)
          });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

function connectWs(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers });
    const messages = [];
    const waiters = [];

    ws.on('message', (data) => {
      const parsed = JSON.parse(String(data));
      if (waiters.length > 0) {
        waiters.shift()(parsed);
      } else {
        messages.push(parsed);
      }
    });

    const nextMessage = (timeoutMs = 2000) => {
      if (messages.length > 0) return Promise.resolve(messages.shift());
      return new Promise((res, rej) => {
        const timer = setTimeout(() => rej(new Error('Timeout esperando mensaje WS')), timeoutMs);
        waiters.push((msg) => {
          clearTimeout(timer);
          res(msg);
        });
      });
    };

    ws.once('open', () => resolve({ ws, nextMessage }));
    ws.once('unexpected-response', (_req, res) => {
      const err = new Error(`HTTP ${res.statusCode}`);
      err.statusCode = res.statusCode;
      reject(err);
    });
    ws.once('error', reject);
  });
}

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'tiktato-overlay-srv-'));
}

test('tokenMatches y resolveCorsOrigin validan tokens en tiempo constante y CORS local', () => {
  assert.equal(tokenMatches('secret123', 'secret123'), true);
  assert.equal(tokenMatches('secret123', 'secret124'), false);
  assert.equal(tokenMatches('secret123', 'short'), false);
  assert.equal(tokenMatches('', ''), false);

  assert.equal(resolveCorsOrigin({ headers: { origin: 'http://127.0.0.1:3477' } }, 3477), 'http://127.0.0.1:3477');
  assert.equal(resolveCorsOrigin({ headers: { origin: 'http://localhost:3477' } }, 3477), 'http://localhost:3477');
  assert.equal(resolveCorsOrigin({ headers: { origin: 'https://evil.example' } }, 3477), 'http://127.0.0.1:3477');
});

test('OverlayServer sirve todos los assets reales de dist-app/overlay, dist-app/shared, APIs, CSP y Range 206/416', async () => {
  const soundsDir = makeTempDir();
  const audioPayload = Buffer.from('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ');
  fs.writeFileSync(path.join(soundsDir, 'sound_test1.mp3'), audioPayload);

  const server = new OverlayServer({
    overlayDir: DIST_OVERLAY,
    sharedDir: DIST_SHARED,
    soundsDir,
    token: TOKEN,
    port: 0,
    logger: { info() {}, warn() {}, error() {} }
  });

  try {
    const port = await server.start();
    server.setConfig({
      accent: '#ff3d81',
      position: 'bottom',
      showGiftImage: true,
      durationMs: 5000,
      masterVolume: 0.8
    });
    server.setJar({
      goalCoins: 1000,
      accent: '#e83e5f',
      currentCoins: 42,
      currentGifts: 3,
      topDonors: [],
      recentGifts: [],
      percent: 4.2,
      completed: false
    });
    server.setGifts([{ id: '5655', name: 'Rosa', nameEn: 'Rose', coins: 1, popular: true, imageUrl: '' }]);

    // Endpoints públicos estáticos reales
    const staticChecks = [
      ['/overlay', 'text/html', true],
      ['/overlay.js', 'text/javascript', false],
      ['/overlay.css', 'text/css', false],
      ['/jar', 'text/html', true],
      ['/jar/test', 'text/html', true],
      ['/jar.js', 'text/javascript', false],
      ['/jar.css', 'text/css', false],
      ['/matter.min.js', 'text/javascript', false],
      ['/assets/jar-back.svg', 'image/svg+xml', false],
      ['/assets/jar-front.svg', 'image/svg+xml', false],
      ['/assets/coin-icon.svg', 'image/svg+xml', false],
      ['/assets/first.svg', 'image/svg+xml', false],
      ['/assets/second.svg', 'image/svg+xml', false],
      ['/assets/third.svg', 'image/svg+xml', false],
      ['/shared/audio-engine.js', 'text/javascript', false],
      ['/shared/utils.js', 'text/javascript', false]
    ];

    for (const [route, expectedMime, expectCsp] of staticChecks) {
      const res = await httpRequest(port, route);
      assert.equal(res.status, 200, `${route} debe responder HTTP 200`);
      assert.ok(
        String(res.headers['content-type']).includes(expectedMime),
        `${route} content-type esperado ${expectedMime}, recibido ${res.headers['content-type']}`
      );
      assert.ok(res.body.length > 0, `${route} no debe estar vacío`);
      if (expectCsp) {
        assert.match(String(res.headers['content-security-policy']), /script-src 'self'/);
        assert.match(String(res.headers['content-security-policy']), /object-src 'none'/);
      }
    }

    // /health
    const health = await httpRequest(port, '/health');
    assert.equal(health.status, 200);
    assert.deepEqual(JSON.parse(health.body.toString('utf8')), {
      ok: true,
      service: 'tiktato-overlay',
      clients: 0
    });

    // APIs autenticadas: 401 sin token, 200 con token
    for (const apiPath of ['/api/config', '/api/jar', '/api/gifts']) {
      const unauth = await httpRequest(port, apiPath);
      assert.equal(unauth.status, 401, `${apiPath} sin token debe dar 401`);
      const badToken = await httpRequest(port, `${apiPath}?token=wrong`);
      assert.equal(badToken.status, 401, `${apiPath} con token malo debe dar 401`);
      const okRes = await httpRequest(port, `${apiPath}?token=${TOKEN}`);
      assert.equal(okRes.status, 200, `${apiPath} con token válido debe dar 200`);
    }

    const apiJar = JSON.parse((await httpRequest(port, `/api/jar?token=${TOKEN}`)).body.toString('utf8'));
    assert.equal(apiJar.currentCoins, 42);
    const apiGifts = JSON.parse((await httpRequest(port, `/api/gifts?token=${TOKEN}`)).body.toString('utf8'));
    assert.equal(apiGifts.gifts[0].id, '5655');

    // /sounds/*: auth, full 200, HEAD 200, OPTIONS 204, Range 206, suffix Range 206, inválido 416, traversal 404
    const soundNoAuth = await httpRequest(port, '/sounds/sound_test1.mp3');
    assert.equal(soundNoAuth.status, 401);

    const soundFull = await httpRequest(port, `/sounds/sound_test1.mp3?token=${TOKEN}`);
    assert.equal(soundFull.status, 200);
    assert.deepEqual(soundFull.body, audioPayload);
    assert.match(String(soundFull.headers['cache-control']), /private/);

    const soundHead = await httpRequest(port, `/sounds/sound_test1.mp3?token=${TOKEN}`, { method: 'HEAD' });
    assert.equal(soundHead.status, 200);
    assert.equal(Number(soundHead.headers['content-length']), audioPayload.length);
    assert.equal(soundHead.body.length, 0);

    const soundOptions = await httpRequest(port, `/sounds/sound_test1.mp3?token=${TOKEN}`, { method: 'OPTIONS' });
    assert.equal(soundOptions.status, 204);

    const soundRange = await httpRequest(port, `/sounds/sound_test1.mp3?token=${TOKEN}`, {
      headers: { Range: 'bytes=0-9' }
    });
    assert.equal(soundRange.status, 206);
    assert.equal(soundRange.headers['content-range'], `bytes 0-9/${audioPayload.length}`);
    assert.equal(soundRange.body.toString('utf8'), '0123456789');

    const soundSuffix = await httpRequest(port, `/sounds/sound_test1.mp3?token=${TOKEN}`, {
      headers: { Range: 'bytes=-5' }
    });
    assert.equal(soundSuffix.status, 206);
    assert.equal(soundSuffix.body.toString('utf8'), 'VWXYZ');

    const soundOob = await httpRequest(port, `/sounds/sound_test1.mp3?token=${TOKEN}`, {
      headers: { Range: 'bytes=9999-10000' }
    });
    assert.equal(soundOob.status, 416);

    const soundBadRange = await httpRequest(port, `/sounds/sound_test1.mp3?token=${TOKEN}`, {
      headers: { Range: 'bytes=abc-def' }
    });
    assert.equal(soundBadRange.status, 416);

    const traversal = await httpRequest(port, `/sounds/%2e%2e%2fpackage.json?token=${TOKEN}`);
    assert.equal(traversal.status, 404);
  } finally {
    await server.stop();
    fs.rmSync(soundsDir, { recursive: true, force: true });
  }
});

test('OverlayServer WebSocket /ws: auth 401, origin 403, hello, hasAlertOverlayClients, coin-jar, alert y tts:duck', async () => {
  const soundsDir = makeTempDir();
  const server = new OverlayServer({
    overlayDir: DIST_OVERLAY,
    sharedDir: DIST_SHARED,
    soundsDir,
    token: TOKEN,
    port: 0,
    logger: { info() {}, warn() {}, error() {} }
  });

  const openSockets = [];
  try {
    const port = await server.start();
    server.setConfig({
      accent: '#ff3d81',
      position: 'top',
      showGiftImage: true,
      durationMs: 4000,
      masterVolume: 0.9
    });
    server.setJar({
      goalCoins: 500,
      accent: '#e83e5f',
      currentCoins: 10,
      currentGifts: 1,
      topDonors: [],
      recentGifts: [],
      percent: 2,
      completed: false
    });
    server.setGifts([{ id: '5655', name: 'Rosa', nameEn: 'Rose', coins: 1, popular: true, imageUrl: '' }]);

    // Bad token -> 401
    await assert.rejects(
      () => connectWs(`ws://127.0.0.1:${port}/ws?token=invalid`),
      (err) => err.statusCode === 401
    );

    // Bad origin -> 403
    await assert.rejects(
      () => connectWs(`ws://127.0.0.1:${port}/ws?token=${TOKEN}`, { Origin: 'https://attacker.invalid' }),
      (err) => err.statusCode === 403
    );

    // Conectar cliente jar únicamente -> hasAlertOverlayClients() debe ser false
    const jarClient = await connectWs(`ws://127.0.0.1:${port}/ws?token=${TOKEN}&client=jar`, {
      Origin: `http://127.0.0.1:${port}`
    });
    openSockets.push(jarClient.ws);

    const jarHello = await jarClient.nextMessage();
    assert.equal(jarHello.type, 'hello');
    assert.equal(jarHello.config.position, 'top');
    assert.equal(jarHello.jar.currentCoins, 10);
    assert.equal(jarHello.gifts.length, 1);
    assert.equal(server.hasAlertOverlayClients(), false);

    // Conectar cliente overlay -> hasAlertOverlayClients() pasa a true
    const overlayClient = await connectWs(`ws://127.0.0.1:${port}/ws?token=${TOKEN}&client=overlay`, {
      Origin: `http://localhost:${port}`
    });
    openSockets.push(overlayClient.ws);

    const overlayHello = await overlayClient.nextMessage();
    assert.equal(overlayHello.type, 'hello');
    assert.equal(server.hasAlertOverlayClients(), true);

    // Broadcast coin-jar:gift, coin-jar:reset, alert y tts:duck
    server.broadcast({
      type: 'coin-jar:gift',
      id: 'jar_1',
      giftId: '5655',
      value: 1,
      giftPictureUrl: '',
      giftName: 'Rosa',
      repeatCount: 3,
      comboTotal: 3,
      username: 'donor1',
      displayName: 'Donor 1',
      profilePictureUrl: '',
      coins: 3,
      test: false
    });
    const jarGiftMsg = await jarClient.nextMessage();
    const overlayGiftMsg = await overlayClient.nextMessage();
    assert.equal(jarGiftMsg.type, 'coin-jar:gift');
    assert.equal(jarGiftMsg.repeatCount, 3);
    assert.equal(overlayGiftMsg.type, 'coin-jar:gift');

    server.broadcast({ type: 'coin-jar:reset' });
    assert.equal((await jarClient.nextMessage()).type, 'coin-jar:reset');
    assert.equal((await overlayClient.nextMessage()).type, 'coin-jar:reset');

    server.broadcast({
      type: 'alert',
      alert: {
        id: 'a1',
        type: 'gift',
        username: 'alice',
        displayName: 'Alice',
        avatarUrl: '',
        giftId: '5655',
        giftName: 'Rosa',
        giftImageUrl: '',
        coins: 1,
        repeatCount: 1,
        streakDelta: 1,
        message: '',
        createdAt: new Date().toISOString(),
        test: false,
        ruleId: 'r1',
        sound: null
      }
    });
    assert.equal((await jarClient.nextMessage()).type, 'alert');
    const alertMsg = await overlayClient.nextMessage();
    assert.equal(alertMsg.type, 'alert');
    assert.equal(alertMsg.alert.id, 'a1');

    // Ducking real via WebSocket
    server.setTtsDucking(true, 0.2);
    await jarClient.nextMessage();
    const duckOn = await overlayClient.nextMessage();
    assert.deepEqual(duckOn, { type: 'tts:duck', active: true, level: 0.2 });

    server.setTtsDucking(false, 5); // clamp a 1
    await jarClient.nextMessage();
    const duckOff = await overlayClient.nextMessage();
    assert.deepEqual(duckOff, { type: 'tts:duck', active: false, level: 1 });
  } finally {
    for (const ws of openSockets) {
      try {
        ws.terminate();
      } catch {
        // Ignored.
      }
    }
    await server.stop();
    fs.rmSync(soundsDir, { recursive: true, force: true });
  }
});

test('OverlayServer cambia automáticamente al siguiente puerto libre si el puerto solicitado está ocupado', async () => {
  const soundsDir = makeTempDir();
  const blocker = http.createServer((_req, res) => res.end('busy'));
  await new Promise((resolve) => blocker.listen(0, '127.0.0.1', resolve));
  const busyPort = blocker.address().port;

  const server = new OverlayServer({
    overlayDir: DIST_OVERLAY,
    sharedDir: DIST_SHARED,
    soundsDir,
    token: TOKEN,
    port: busyPort,
    logger: { info() {}, warn() {}, error() {} }
  });

  try {
    const boundPort = await server.start();
    assert.notEqual(boundPort, busyPort);
    assert.ok(boundPort > busyPort);
  } finally {
    await server.stop();
    await new Promise((resolve) => blocker.close(resolve));
    fs.rmSync(soundsDir, { recursive: true, force: true });
  }
});
