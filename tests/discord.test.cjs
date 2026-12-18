const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');

const d = require('../dist-app/lib/discord.cjs');
const store = require('../dist-app/lib/store.cjs');

const HOOK = 'https://discord.com/api/webhooks/123456789/abc-DEF_ghi';

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body || {}), { status, headers: { 'Content-Type': 'application/json' } });
}

function get(url) {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode));
      })
      .on('error', reject);
  });
}

test('PKCE: el challenge es base64url(SHA256(verifier))', () => {
  const rfc = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
  assert.equal(d.createCodeChallenge(rfc), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  const { verifier, challenge } = d.generatePkce();
  assert.equal(challenge, crypto.createHash('sha256').update(verifier).digest('base64url'));
  assert.ok(verifier.length >= 43 && !/[+/=]/.test(verifier));
});

test('URL de autorización con client_id, scope, redirect exacto y S256', () => {
  const url = new URL(d.buildAuthorizeUrl({ state: 'st', challenge: 'ch' }));
  const p = url.searchParams;
  assert.equal(url.origin + url.pathname, 'https://discord.com/oauth2/authorize');
  assert.equal(p.get('client_id'), '1583004108712058985');
  assert.equal(p.get('response_type'), 'code');
  assert.equal(p.get('scope'), 'webhook.incoming');
  assert.equal(p.get('redirect_uri'), 'http://127.0.0.1:53682/callback');
  assert.equal(p.get('state'), 'st');
  assert.equal(p.get('code_challenge'), 'ch');
  assert.equal(p.get('code_challenge_method'), 'S256');
});

test('validación de URL de webhook', () => {
  assert.equal(d.isValidWebhookUrl(HOOK), true);
  assert.equal(d.isValidWebhookUrl('https://discordapp.com/api/webhooks/1/abc'), true);
  assert.equal(d.isValidWebhookUrl('http://discord.com/api/webhooks/1/abc'), false);
  assert.equal(d.isValidWebhookUrl('https://evil.com/api/webhooks/1/abc'), false);
  assert.equal(d.isValidWebhookUrl('https://discord.com.evil.com/api/webhooks/1/abc'), false);
  assert.equal(d.isValidWebhookUrl('https://discord.com/api/webhooks/abc/def'), false);
  assert.equal(d.isValidWebhookUrl(''), false);
  assert.equal(d.redactWebhookUrl(HOOK).includes('abc-DEF'), false);
});

test('formateo del mensaje con variables, default y @everyone', () => {
  const vars = { usuario: 'pepe', url: 'https://www.tiktok.com/@pepe/live' };
  assert.equal(
    d.formatLiveMessage('Hola {usuario} {usuario} -> {url}', vars),
    'Hola pepe pepe -> https://www.tiktok.com/@pepe/live'
  );
  assert.equal(d.formatLiveMessage('', vars), '🔴 ¡pepe está en vivo en TikTok! https://www.tiktok.com/@pepe/live');
  assert.ok(d.formatLiveMessage('x', vars, true).startsWith('@everyone '));
  assert.equal(d.liveUrl('pepe'), 'https://www.tiktok.com/@pepe/live');
});

test('guard: un solo aviso por live (roomId) y ventana de 30 min como respaldo', () => {
  const t0 = 1_000_000;
  // Con roomId: no repite nunca para el mismo live (ni a las 2h ni a las 6h)
  assert.equal(d.shouldNotify(0, t0, { roomId: 'room-1', lastNotifiedRoomId: '' }), true);
  assert.equal(d.shouldNotify(t0, t0 + 2 * 3600_000, { roomId: 'room-1', lastNotifiedRoomId: 'room-1' }), false);
  assert.equal(d.shouldNotify(t0, t0 + 6 * 3600_000, { roomId: 'room-1', lastNotifiedRoomId: 'room-1' }), false);
  // Nuevo live (distinto roomId): sí avisa
  assert.equal(d.shouldNotify(t0, t0 + 60_000, { roomId: 'room-2', lastNotifiedRoomId: 'room-1' }), true);
  // Sin roomId: respaldo de 30 min
  assert.equal(d.shouldNotify(0, t0), true);
  assert.equal(d.shouldNotify(t0, t0 + 60_000), false);
  assert.equal(d.shouldNotify(t0, t0 + 29 * 60_000), false);
  assert.equal(d.shouldNotify(t0, t0 + 30 * 60_000), true);
});

test('sendWebhook: payload, allowed_mentions y username', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return new Response(null, { status: 204 });
  };
  const r1 = await d.sendWebhook(HOOK, 'hola', { fetchImpl });
  const r2 = await d.sendWebhook(HOOK, 'hola', { fetchImpl, mentionEveryone: true });
  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);
  assert.equal(calls[0].url, HOOK);
  assert.equal(calls[0].body.username, 'TikTato');
  assert.deepEqual(calls[0].body.allowed_mentions, { parse: [] });
  assert.deepEqual(calls[1].body.allowed_mentions, { parse: ['everyone'] });
});

test('sendWebhook: 429 reintenta una vez respetando retry_after', async () => {
  let n = 0;
  const waits = [];
  const fetchImpl = async () => (++n === 1 ? jsonResponse(429, { retry_after: 0.5 }) : new Response(null, { status: 204 }));
  const r = await d.sendWebhook(HOOK, 'x', { fetchImpl, sleep: async (ms) => waits.push(ms) });
  assert.equal(r.ok, true);
  assert.equal(n, 2);
  assert.deepEqual(waits, [500]);

  n = 0;
  const always429 = async () => (n++, jsonResponse(429, { retry_after: 0 }));
  const r2 = await d.sendWebhook(HOOK, 'x', { fetchImpl: always429, sleep: async () => {} });
  assert.equal(r2.ok, false);
  assert.equal(n, 2);
});

test('sendWebhook: 404/401 marcan webhook como eliminado y errores de red no lanzan', async () => {
  for (const status of [404, 401]) {
    const r = await d.sendWebhook(HOOK, 'x', { fetchImpl: async () => jsonResponse(status) });
    assert.equal(r.ok, false);
    assert.equal(r.gone, true);
  }
  const r500 = await d.sendWebhook(HOOK, 'x', { fetchImpl: async () => jsonResponse(500) });
  assert.equal(r500.gone, false);
  const net = await d.sendWebhook(HOOK, 'x', {
    fetchImpl: async () => {
      throw new Error('ECONNRESET');
    }
  });
  assert.equal(net.ok, false);
  assert.equal(net.gone, false);
});

test('callback OAuth: state inválido se rechaza, el válido entrega el code y cierra', async () => {
  let port;
  const ready = new Promise((r) => (port = r));
  const handle = d.waitForOAuthCallback({ state: 'good', port: 0, timeoutMs: 5000, onListening: (p) => port(p) });
  const p = await ready;
  assert.equal(await get(`http://127.0.0.1:${p}/callback?code=evil&state=bad`), 400);
  assert.equal(await get(`http://127.0.0.1:${p}/callback?code=evil`), 400);
  assert.equal(await get(`http://127.0.0.1:${p}/callback?code=ok123&state=good`), 200);
  assert.equal(await handle.promise, 'ok123');
  await assert.rejects(get(`http://127.0.0.1:${p}/callback?code=x&state=good`));
});

test('callback OAuth: access_denied, timeout y puerto ocupado', async () => {
  let port;
  const ready = new Promise((r) => (port = r));
  const h = d.waitForOAuthCallback({ state: 's', port: 0, timeoutMs: 5000, onListening: (p) => port(p) });
  const p = await ready;
  const rejected = assert.rejects(h.promise, { code: 'cancelled' });
  await get(`http://127.0.0.1:${p}/callback?error=access_denied&state=s`);
  await rejected;

  const t = d.waitForOAuthCallback({ state: 's', port: 0, timeoutMs: 50 });
  await assert.rejects(t.promise, { code: 'timeout' });

  const blocker = http.createServer();
  await new Promise((r) => blocker.listen(0, '127.0.0.1', r));
  const busy = d.waitForOAuthCallback({ state: 's', port: blocker.address().port, timeoutMs: 5000 });
  await assert.rejects(busy.promise, { code: 'port-busy' });
  blocker.close();
});

test('intercambio de code: params PKCE sin secret y solo se conserva el webhook', async () => {
  let sent;
  const fetchImpl = async (url, init) => {
    sent = { url, params: new URLSearchParams(init.body) };
    return jsonResponse(200, {
      access_token: 'AT',
      refresh_token: 'RT',
      webhook: { id: '1', token: 't', url: HOOK, channel_id: '2', guild_id: '3', name: 'avisos' }
    });
  };
  const grant = await d.exchangeCodeForWebhook({ code: 'C', verifier: 'V', fetchImpl });
  assert.equal(sent.url, 'https://discord.com/api/oauth2/token');
  assert.equal(sent.params.get('grant_type'), 'authorization_code');
  assert.equal(sent.params.get('code_verifier'), 'V');
  assert.equal(sent.params.get('client_id'), '1583004108712058985');
  assert.equal(sent.params.get('redirect_uri'), 'http://127.0.0.1:53682/callback');
  assert.equal(sent.params.has('client_secret'), false);
  assert.deepEqual(grant, { url: HOOK, name: 'avisos' });

  await assert.rejects(
    d.exchangeCodeForWebhook({ code: 'C', verifier: 'V', fetchImpl: async () => jsonResponse(400) }),
    { code: 'exchange-failed' }
  );
});

test('config: v2.0.0 sin campo discord carga con defaults y valores inválidos se sanean', () => {
  const legacy = store.normalizeConfig({ version: 2, username: 'pepe' });
  assert.equal(legacy.discord.webhookUrl, '');
  assert.equal(legacy.discord.enabled, true);
  assert.equal(legacy.discord.mentionEveryone, false);
  assert.equal(legacy.discord.message, d.DISCORD_DEFAULT_MESSAGE);
  assert.equal(legacy.discord.lastNotifiedRoomId, '');
  const bad = store.normalizeConfig({ discord: { webhookUrl: 'https://evil.com/x', message: '  ', enabled: false } });
  assert.equal(bad.discord.webhookUrl, '');
  assert.equal(bad.discord.enabled, false);
  assert.equal(bad.discord.message, d.DISCORD_DEFAULT_MESSAGE);
  const ok = store.normalizeConfig({
    discord: { webhookUrl: HOOK, lastNotifiedAt: 5, lastNotifiedRoomId: ' 732198 ' }
  });
  assert.equal(ok.discord.webhookUrl, HOOK);
  assert.equal(ok.discord.lastNotifiedAt, 5);
  assert.equal(ok.discord.lastNotifiedRoomId, '732198');
});
