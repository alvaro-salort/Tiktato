const test = require('node:test');
const assert = require('node:assert/strict');

const tiktok = require('../dist-app/lib/tiktok-service.cjs');

test('cleanUsername limpia URLs, arrobas, rutas, parámetros y caracteres inválidos', () => {
  assert.equal(tiktok.cleanUsername('@Streamer.Live_1'), 'Streamer.Live_1');
  assert.equal(tiktok.cleanUsername('https://www.tiktok.com/@MiCanal/live?lang=es'), 'MiCanal');
  assert.equal(tiktok.cleanUsername('http://tiktok.com/usuario#top'), 'usuario');
  assert.equal(tiktok.cleanUsername('  user!!name  '), 'username');
  assert.equal(tiktok.cleanUsername('a'.repeat(120)).length, 80);
});

test('friendlyError traduce errores conocidos de TikTok y red', () => {
  assert.match(tiktok.friendlyError({ message: 'STREAM_SUSPENDED' }), /suspendido/i);
  assert.match(tiktok.friendlyError({ name: 'UserNotFoundError', message: 'not found' }), /no encuentra ese usuario/i);
  assert.match(tiktok.friendlyError({ name: 'HostNotOnlineError', message: 'offline' }), /no está en directo/i);
  assert.match(tiktok.friendlyError({ name: 'AgeRestrictedError', message: '18+' }), /\+18/i);
  assert.match(tiktok.friendlyError({ name: 'SessionRequiredError' }), /sesión iniciada/i);
  assert.match(tiktok.friendlyError({ name: 'DeviceBlockedError' }), /bloqueó temporalmente este dispositivo/i);
  assert.match(tiktok.friendlyError({ message: 'HTTP 429 rate limited' }), /limitó la conexión/i);
  assert.match(tiktok.friendlyError({ name: 'TtwidMissingError' }), /identificador anónimo/i);
  assert.match(tiktok.friendlyError(new Error('fetch failed ECONNRESET')), /conexión a Internet/i);
  assert.equal(tiktok.friendlyError(new Error('Custom error xyz')), 'Custom error xyz');
});

test('sessionCookie construye el encabezado de cookies esperado', () => {
  assert.equal(tiktok.sessionCookie('', ''), '');
  assert.equal(tiktok.sessionCookie('abc123'), 'sessionid=abc123; sid_tt=abc123');
  assert.equal(
    tiktok.sessionCookie('abc123', 'useast5'),
    'sessionid=abc123; sid_tt=abc123; tt-target-idc=useast5'
  );
});

test('resolveRoomId resuelve sala online, rechaza offline/usuario inexistente y usa fallback scrapeProfile', async () => {
  const originalFetch = global.fetch;
  try {
    let seenUrl = '';
    global.fetch = async (url) => {
      seenUrl = String(url);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          statusCode: 0,
          data: { user: { roomId: '777888999', status: 2 }, liveRoom: { status: 2 } }
        })
      };
    };

    const roomId = await tiktok.resolveRoomId('mi_streamer', 'sessionid=abc');
    assert.equal(roomId, '777888999');
    assert.match(seenUrl, /uniqueId=mi_streamer/);
    assert.match(seenUrl, /user_is_login=true/);

    // Offline (status 4)
    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        statusCode: 0,
        data: { user: { roomId: '777888999', status: 4 }, liveRoom: { status: 4 } }
      })
    });
    await assert.rejects(() => tiktok.resolveRoomId('offline_user'), (err) => err.name === 'HostNotOnlineError');

    // Usuario inexistente (statusCode 19881007)
    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({ statusCode: 19881007 })
    });
    await assert.rejects(() => tiktok.resolveRoomId('ghost_user'), (err) => err.name === 'UserNotFoundError');

    // API HTTP 500 -> fallback a scrapeProfile
    global.fetch = async () => ({ ok: false, status: 500, json: async () => ({}) });
    const scrapedRoom = await tiktok.resolveRoomId('fallback_user', '', {
      scrapeProfile: async () => ({ roomId: '999000111' })
    });
    assert.equal(scrapedRoom, '999000111');

    // Fallback devuelve sin roomId -> HostNotOnlineError
    await assert.rejects(
      () =>
        tiktok.resolveRoomId('fallback_offline', '', {
          scrapeProfile: async () => ({ roomId: '0' })
        }),
      (err) => err.name === 'HostNotOnlineError'
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test('TikTokService: dedup por msgId, dedup de chat/barrage en 3s, sin descartar ticks de combos', () => {
  const service = new tiktok.TikTokService({ logger: { info() {}, warn() {}, error() {} } });
  const received = [];
  service.on('event', (evt) => received.push(evt));

  // Chat normal y duplicado por mismo msgId
  const c1 = service.ingestEvent(
    'chat',
    { user: { userId: 'u1', uniqueId: 'ana' }, common: { msgId: 'msg_1' }, comment: 'Hola mundo' },
    1000
  );
  const c1Dup = service.ingestEvent(
    'chat',
    { user: { userId: 'u1', uniqueId: 'ana' }, common: { msgId: 'msg_1' }, comment: 'Hola mundo' },
    1200
  );
  assert.ok(c1);
  assert.equal(c1Dup, null);

  // Barrage con distinto msgId pero mismo usuario + texto normalizado dentro de 3s -> deduplicado
  const barrageDup = service.ingestEvent(
    'barrage',
    { user: { userId: 'u1', uniqueId: 'ana' }, common: { msgId: 'msg_2' }, content: '  hola   MUNDO ' },
    2500
  );
  assert.equal(barrageDup, null);

  // Mismo texto tras >= 3s -> permitido
  const afterWindow = service.ingestEvent(
    'chat',
    { user: { userId: 'u1', uniqueId: 'ana' }, common: { msgId: 'msg_3' }, comment: 'Hola mundo' },
    4500
  );
  assert.ok(afterWindow);

  // Ticks de regalo con mismo msgId pero distinto repeatCount/repeatEnd NO son descartados
  const g1 = service.ingestEvent(
    'gift',
    { user: { userId: 'u2', uniqueId: 'bob' }, common: { msgId: 'gmsg_1' }, giftId: '5655', gift: { name: 'Rose', diamondCount: 1, type: 1 }, repeatCount: 1, repeatEnd: 0, groupId: 'grp1' },
    5000
  );
  const g2 = service.ingestEvent(
    'gift',
    { user: { userId: 'u2', uniqueId: 'bob' }, common: { msgId: 'gmsg_1' }, giftId: '5655', gift: { name: 'Rose', diamondCount: 1, type: 1 }, repeatCount: 2, repeatEnd: 0, groupId: 'grp1' },
    5200
  );
  const g3 = service.ingestEvent(
    'gift',
    { user: { userId: 'u2', uniqueId: 'bob' }, common: { msgId: 'gmsg_1' }, giftId: '5655', gift: { name: 'Rose', diamondCount: 1, type: 1 }, repeatCount: 2, repeatEnd: 1, groupId: 'grp1' },
    5500
  );
  assert.ok(g1 && g2 && g3);
  assert.equal(received.filter((e) => e.type === 'gift').length, 3);
});

test('TikTokService: MAX_BACKLOG_CHAT = 5 e imDelete limpia mensajes del backlog y recuerda msgIds', () => {
  assert.equal(tiktok.MAX_BACKLOG_CHAT, 5);
  const service = new tiktok.TikTokService({ logger: { info() {}, warn() {}, error() {} } });
  const received = [];
  service.on('event', (evt) => received.push(evt));

  service.beginBacklogWindow();
  for (let i = 1; i <= 8; i += 1) {
    service.ingestEvent(
      'chat',
      {
        user: { userId: i === 6 ? 'banned_user' : `u${i}`, uniqueId: `user${i}` },
        common: { msgId: `chat_${i}` },
        comment: `Mensaje ${i}`
      },
      1000 + i
    );
  }

  // imDelete antes de flush: elimina chat_7 por msgId y chat_6 por userId
  service.ingestEvent('imDelete', { deleteMsgIdsList: ['chat_7', 'future_del'], deleteUserIdsList: ['banned_user'] }, 1500);
  const flushed = service.flushBacklog();

  assert.equal(flushed.length, 5);
  const flushedIds = flushed.map((e) => e.msgId);
  assert.deepEqual(flushedIds, ['chat_2', 'chat_3', 'chat_4', 'chat_5', 'chat_8']);

  // Un mensaje con msgId ya eliminado por imDelete se ignora si llega tarde
  const lateDeleted = service.ingestEvent(
    'chat',
    { user: { userId: 'u99', uniqueId: 'u99' }, common: { msgId: 'future_del' }, comment: 'spam' },
    2000
  );
  assert.equal(lateDeleted, null);
});

test('TikTokService: handleControlEvent maneja acciones 1 (pausa), 2 (reanudar), 3 (fin) y 4 (suspendido)', async () => {
  const service = new tiktok.TikTokService({ logger: { info() {}, warn() {}, error() {} } });
  const controls = [];
  service.on('control', (c) => controls.push(c));

  service.handleControlEvent({ action: 1 });
  assert.equal(service.getStatus().paused, true);
  assert.equal(service.getStatus().state, 'connected');

  service.handleControlEvent({ action: 2 });
  assert.equal(service.getStatus().paused, false);
  assert.equal(service.getStatus().state, 'connected');

  service.handleControlEvent({ action: 3 });
  assert.equal(service.getStatus().state, 'disconnected');
  assert.match(service.getStatus().message, /terminó/i);

  service.handleControlEvent({ action: 4 });
  assert.equal(service.getStatus().state, 'error');
  assert.equal(service.getStatus().suspended, true);
  assert.match(service.getStatus().message, /STREAM_SUSPENDED/);

  assert.deepEqual(
    controls.map((c) => c.status),
    ['paused', 'resumed', 'ended', 'suspended']
  );

  await service.disconnect();
});

test('TikTokService: disconnect({ preserveHistory }) conserva o limpia el historial de deduplicación y detiene polling', async () => {
  const service = new tiktok.TikTokService({ logger: { info() {}, warn() {}, error() {} } });

  const first = service.ingestEvent(
    'chat',
    { user: { userId: 'u1', uniqueId: 'ana' }, common: { msgId: 'keep_1' }, comment: 'Mensaje único' },
    1000
  );
  assert.ok(first);

  // Con preserveHistory: true, keep_1 sigue siendo deduplicado
  await service.disconnect({ preserveHistory: true });
  const dupAfterPreserve = service.ingestEvent(
    'chat',
    { user: { userId: 'u1', uniqueId: 'ana' }, common: { msgId: 'keep_1' }, comment: 'Mensaje único' },
    5000
  );
  assert.equal(dupAfterPreserve, null);

  // Con preserveHistory: false (default), historial limpio
  await service.disconnect();
  assert.equal(service.getStatus().state, 'disconnected');
  assert.equal(service.getStatus().reconnecting, false);
  assert.equal(service.getStatus().retryIn, 0);

  const allowedAfterReset = service.ingestEvent(
    'chat',
    { user: { userId: 'u1', uniqueId: 'ana' }, common: { msgId: 'keep_1' }, comment: 'Mensaje único' },
    6000
  );
  assert.ok(allowedAfterReset);
});
