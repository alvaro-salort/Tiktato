const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const i18n = require('../dist-app/lib/i18n.cjs');
const { formatGiftTTS, localeFromVoiceLanguage } = require('../dist-app/lib/tts-engine.cjs');
const { friendlyError } = require('../dist-app/lib/tiktok-service.cjs');
const { formatLiveMessage, getDiscordDefaultMessage, isBuiltinDiscordDefault } = require('../dist-app/lib/discord.cjs');
const { getReleaseNotes, resolveWhatsNew } = require('../dist-app/lib/changelog.cjs');
const { getEquivalentGiftNames, localizeCatalogForLanguage, DEFAULT_GIFTS } = require('../dist-app/lib/gifts-catalog.cjs');
const { stripTestSuffix } = require('../dist-app/lib/utils.cjs');
const { createDefaultConfig, normalizeConfig, saveConfig, loadConfig } = require('../dist-app/lib/store.cjs');
const { normalizeTikTokEvent, makeTestEvent } = require('../dist-app/lib/events.cjs');
const { FishAudioService } = require('../dist-app/lib/fish-audio.cjs');
const helpers = require('../dist-app/lib/renderer-helpers.cjs');

function placeholders(str) {
  return [...String(str).matchAll(/\{([a-zA-Z0-9_]+)\}/g)]
    .map((m) => m[1])
    .sort()
    .join(',');
}

test('i18n: paridad exacta de claves, valores no vacíos y placeholders en es/en/pt', () => {
  const esKeys = Object.keys(i18n.DICTIONARIES.es).sort();
  assert.ok(esKeys.length >= 250, `Se esperaban >=250 claves, hay ${esKeys.length}`);

  for (const locale of ['en', 'pt']) {
    const dict = i18n.DICTIONARIES[locale];
    assert.deepEqual(Object.keys(dict).sort(), esKeys, `Claves distintas en ${locale}`);
    for (const key of esKeys) {
      assert.equal(typeof dict[key], 'string', `Valor inválido en ${locale}.${key}`);
      assert.ok(dict[key].length > 0, `Traducción vacía en ${locale}.${key}`);
      assert.equal(
        placeholders(dict[key]),
        placeholders(i18n.DICTIONARIES.es[key]),
        `Placeholders distintos en ${locale}.${key}`
      );
    }
  }
});

test('i18n: resolveLanguagePreference detecta es/pt y cae a en para otros idiomas', () => {
  assert.equal(i18n.resolveLanguagePreference('auto', 'es-AR'), 'es');
  assert.equal(i18n.resolveLanguagePreference('auto', 'es-ES'), 'es');
  assert.equal(i18n.resolveLanguagePreference('auto', 'pt-BR'), 'pt');
  assert.equal(i18n.resolveLanguagePreference('auto', 'pt-PT'), 'pt');
  assert.equal(i18n.resolveLanguagePreference('auto', 'en-US'), 'en');
  assert.equal(i18n.resolveLanguagePreference('auto', 'fr-FR'), 'en');
  assert.equal(i18n.resolveLanguagePreference('auto', 'hi-IN'), 'en');
  assert.equal(i18n.resolveLanguagePreference('pt', 'en-US'), 'pt');
  assert.equal(i18n.resolveLanguagePreference('en', 'es-AR'), 'en');
  assert.equal(i18n.resolveLanguagePreference('es', 'pt-BR'), 'es');
  assert.equal(i18n.normalizeLanguagePreference('de'), 'auto');
});

test('i18n: TTS, errores de TikTok, Discord, changelog y sonidos integrados en es/en/pt', () => {
  assert.equal(formatGiftTTS('Ana', 'Rosa', 1, 'es'), 'Ana envió Rosa');
  assert.equal(formatGiftTTS('Ana', 'Rose', 5, 'en'), 'Ana sent 5 Rose');
  assert.equal(formatGiftTTS('Ana', 'Rosa', 3, 'pt'), 'Ana enviou 3 Rosa');
  assert.equal(localeFromVoiceLanguage('en-US', 'es'), 'en');
  assert.equal(localeFromVoiceLanguage('pt-BR', 'es'), 'pt');
  assert.equal(localeFromVoiceLanguage('es-MX', 'en'), 'es');

  assert.match(friendlyError({ name: 'HostNotOnlineError' }, 'en'), /not live/i);
  assert.match(friendlyError({ name: 'HostNotOnlineError' }, 'pt'), /não está ao vivo/i);
  assert.match(friendlyError({ name: 'HostNotOnlineError' }, 'es'), /no está en directo/i);

  assert.equal(
    formatLiveMessage('Live: {user} -> {url}', { usuario: 'pepe', url: 'https://t.co/live' }, false, 'en'),
    'Live: pepe -> https://t.co/live'
  );
  assert.equal(isBuiltinDiscordDefault(getDiscordDefaultMessage('en')), true);
  assert.equal(isBuiltinDiscordDefault(getDiscordDefaultMessage('pt')), true);
  assert.equal(isBuiltinDiscordDefault('Custom live alert'), false);

  assert.match(getReleaseNotes('2.3.0', 'en').title, /v2\.3\.0/);
  assert.match(getReleaseNotes('2.3.0', 'pt').title, /v2\.3\.0/);
  assert.equal(
    resolveWhatsNew({ previousSeenVersion: '2.2.0', currentVersion: '2.3.0', isExistingInstall: true, locale: 'en' }).title,
    "What's new in v2.3.0"
  );

  assert.equal(helpers.getSoundDisplayName('builtin:coin', [], 'en'), 'Coin');
  assert.equal(helpers.getSoundDisplayName('builtin:coin', [], 'pt'), 'Moeda');
  assert.equal(helpers.getSoundDisplayName('builtin:coin', [], 'es'), 'Moneda');
});

test('i18n: regalos equivalentes (es/en/pt), stripTestSuffix y persistencia de language', () => {
  assert.equal(stripTestSuffix('Rosa de teste'), 'rosa');
  assert.equal(stripTestSuffix('Test Rose'), 'rose');
  const fingerHeart = getEquivalentGiftNames('Finger Heart', DEFAULT_GIFTS);
  assert.ok(fingerHeart.includes('corazon coreano'));
  assert.ok(fingerHeart.includes('coracao com os dedos'));

  const enCatalog = localizeCatalogForLanguage(DEFAULT_GIFTS, 'en');
  assert.equal(enCatalog.find((g) => g.id === '11046')?.name, 'Galaxy');
  const ptCatalog = localizeCatalogForLanguage(DEFAULT_GIFTS, 'pt');
  assert.equal(ptCatalog.find((g) => g.id === '11046')?.name, 'Galáxia');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tiktato-i18n-'));
  try {
    const def = createDefaultConfig({ systemLocale: 'pt-BR' });
    assert.equal(def.language, 'auto');
    assert.equal(def.tts.voiceLanguage, 'pt-BR');
    saveConfig(tmp, { ...def, language: 'en' });
    assert.equal(loadConfig(tmp).language, 'en');
    assert.equal(normalizeConfig({ language: 'invalid' }).language, 'auto');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('i18n: whatsNew combinado al saltar desde <2.2.0, eventos en vivo, pruebas y FishAudio', async () => {
  const skipped = resolveWhatsNew({
    previousSeenVersion: '2.1.3',
    currentVersion: '2.3.0',
    isExistingInstall: true,
    locale: 'es'
  });
  assert.equal(skipped.items.length, 4);
  assert.equal(skipped.items[0].label, 'Rediseño UI');
  assert.equal(skipped.items[1].label, 'Frasco realista');
  assert.equal(skipped.items[2].label, 'Inglés y portugués');

  const from22 = resolveWhatsNew({
    previousSeenVersion: '2.2.0',
    currentVersion: '2.3.0',
    isExistingInstall: true,
    locale: 'es'
  });
  assert.equal(from22.items.length, 3);
  assert.equal(from22.items[0].label, 'Inglés y portugués');

  const same = resolveWhatsNew({
    previousSeenVersion: '2.3.0',
    currentVersion: '2.3.0',
    isExistingInstall: true,
    locale: 'es'
  });
  assert.equal(same, null);

  const enLiveGift = normalizeTikTokEvent(
    'gift',
    { giftId: '5655', giftName: 'Rose', repeatCount: 1, user: { uniqueId: 'bob' } },
    1000,
    'en'
  );
  assert.equal(enLiveGift.giftName, 'Rose');

  const ptLiveGift = normalizeTikTokEvent(
    'gift',
    { giftId: '11046', giftName: 'Galaxy', repeatCount: 1, user: { uniqueId: 'bia' } },
    1000,
    'pt'
  );
  assert.equal(ptLiveGift.giftName, 'Galáxia');

  const enTest = makeTestEvent({ type: 'gift' }, 'en');
  assert.equal(enTest.displayName, 'Test viewer');
  assert.equal(enTest.giftName, 'Rose');

  const fish = new FishAudioService({ getLocale: () => 'en' });
  const keyRes = await fish.testApiKey('');
  assert.equal(keyRes.code, 'MISSING_API_KEY');
  assert.match(keyRes.error, /Enter your Fish Audio API Key/i);
});
