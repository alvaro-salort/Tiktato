const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const catalog = require('../dist-app/lib/gifts-catalog.cjs');

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'tiktato-gifts-'));
}

test('detectSystemLanguage y detectSystemRegion resuelven locale y zona horaria', () => {
  assert.equal(catalog.detectSystemLanguage({ locale: 'es-AR' }), 'es');
  assert.equal(catalog.detectSystemLanguage({ locale: 'en_US' }), 'en');
  assert.equal(catalog.detectSystemLanguage({ locale: 'pt-BR' }), 'pt');

  assert.equal(catalog.detectSystemRegion({ locale: 'es-MX', timeZone: 'UTC' }), 'MX');
  assert.equal(catalog.detectSystemRegion({ locale: 'zh-Hans-CN', timeZone: 'UTC' }), 'CN');
  assert.equal(catalog.detectSystemRegion({ locale: 'es', timeZone: 'America/Argentina/Mendoza' }), 'AR');
  assert.equal(catalog.detectSystemRegion({ locale: 'es', timeZone: 'Europe/Madrid' }), 'ES');
  assert.equal(catalog.detectSystemRegion({ locale: 'en', timeZone: 'America/New_York' }), 'US');
  assert.equal(catalog.detectSystemRegion({ locale: 'es', timeZone: 'UTC' }), 'AR');
  assert.equal(catalog.detectSystemRegion({ locale: 'en', timeZone: 'UTC' }), 'US');
});

test('mergeGifts restringe popular a DEFAULT_GIFTS y ordena populares primero y luego por monedas', () => {
  const merged = catalog.mergeGifts(catalog.DEFAULT_GIFTS, [
    { id: '999001', name: 'Concha regional', nameEn: 'Regional Shell', coins: 1, popular: true, imageUrl: '' },
    { id: '999002', name: 'Corona épica', nameEn: 'Epic Crown', coins: 50000, popular: true, imageUrl: '' },
    { id: '5655', name: 'Rosa', nameEn: 'Rose', coins: 1, imageUrl: 'https://cdn.example/rose-updated.webp' }
  ]);

  const shell = merged.find((g) => g.id === '999001');
  const crown = merged.find((g) => g.id === '999002');
  const rose = merged.find((g) => g.id === '5655');

  assert.equal(shell.popular, false, 'Un regalo extra nunca debe marcarse popular');
  assert.equal(crown.popular, false);
  assert.equal(rose.popular, true);
  assert.equal(rose.imageUrl, 'https://cdn.example/rose-updated.webp');

  // Todos los populares van antes que los no populares
  const firstNonPopularIdx = merged.findIndex((g) => !g.popular);
  assert.ok(firstNonPopularIdx > 0);
  for (let i = firstNonPopularIdx; i < merged.length; i += 1) {
    assert.equal(merged[i].popular, false);
  }
});

test('loadGiftsCatalog valida región del caché e invalida si proviene de otra región', () => {
  const dir = makeTempDir();
  try {
    const cacheFile = path.join(dir, 'gifts-cache.json');
    fs.writeFileSync(
      cacheFile,
      JSON.stringify({
        version: 2,
        region: 'MX',
        language: 'es',
        gifts: [{ id: '888001', name: 'Taco Especial', nameEn: 'Special Taco', coins: 15, imageUrl: '' }]
      }),
      'utf8'
    );

    // Misma región -> carga regalo regional
    const mxCatalog = catalog.loadGiftsCatalog(dir, { region: 'MX' });
    assert.ok(mxCatalog.some((g) => g.id === '888001'));

    // Otra región -> ignora caché y usa DEFAULT_GIFTS
    const arCatalog = catalog.loadGiftsCatalog(dir, { region: 'AR' });
    assert.equal(arCatalog.some((g) => g.id === '888001'), false);
    assert.ok(arCatalog.some((g) => g.id === '5655'));

    // Caché corrupto -> fallback limpio
    fs.writeFileSync(cacheFile, '{not json', 'utf8');
    const fallback = catalog.loadGiftsCatalog(dir, { region: 'MX' });
    assert.ok(fallback.length >= catalog.DEFAULT_GIFTS.length);
  } finally {
    catalog.loadGiftsCatalog();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('findGiftById, findGiftByName y getEquivalentGiftNames resuelven sinónimos y sufijos', () => {
  catalog.loadGiftsCatalog();
  assert.equal(catalog.findGiftById('5655')?.name, 'Rosa');
  assert.equal(catalog.findGiftById('no-existe'), null);

  assert.equal(catalog.findGiftByName('Rose')?.id, '5655');
  assert.equal(catalog.findGiftByName('Rosa de prueba')?.id, '5655');
  assert.equal(catalog.findGiftByName('Test Rose')?.id, '5655');
  assert.equal(catalog.findGiftByName('Corazón (10)')?.coins, 1); // strips "(10)" -> matches Corazón
  assert.equal(catalog.findGiftByName('Galaxy')?.id, '11046');

  const roseAliases = catalog.getEquivalentGiftNames('Rosa');
  assert.ok(roseAliases.includes('rose'));
  assert.ok(roseAliases.includes('rosa'));

  const fingerAliases = catalog.getEquivalentGiftNames('Finger Heart');
  assert.ok(fingerAliases.includes('corazon coreano'));
  assert.ok(fingerAliases.includes('korean heart'));
});

test('refreshGiftsCatalog consulta API regional, omite regalos ocultos/grises/linkmic y guarda caché v2', async () => {
  const dir = makeTempDir();
  const originalFetch = global.fetch;
  try {
    global.fetch = async (url) => {
      const u = new URL(String(url));
      const lang = u.searchParams.get('app_language');
      const region = u.searchParams.get('region');
      assert.equal(region, 'AR');
      const gifts = [
        {
          id: 777001,
          name: lang === 'en' ? 'Mate Cup' : 'Mate',
          diamond_count: 5,
          is_displayed_on_panel: true,
          image: { url_list: ['https://cdn.example/mate.webp'] }
        },
        { id: 777002, name: 'Hidden', diamond_count: 1, is_displayed_on_panel: false },
        { id: 777003, name: 'Gray', diamond_count: 1, is_gray: true },
        { id: 777004, name: 'Linkmic', diamond_count: 1, for_linkmic: true }
      ];
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ data: { pages: [{ gifts }] } })
      };
    };

    const refreshed = await catalog.refreshGiftsCatalog(dir, { region: 'AR', language: 'es' });
    const mate = refreshed.find((g) => g.id === '777001');
    assert.ok(mate);
    assert.equal(mate.name, 'Mate');
    assert.equal(mate.nameEn, 'Mate Cup');
    assert.equal(mate.popular, false);
    assert.equal(refreshed.some((g) => g.id === '777002' || g.id === '777003' || g.id === '777004'), false);

    const cacheFile = path.join(dir, 'gifts-cache.json');
    const saved = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    assert.equal(saved.version, 2);
    assert.equal(saved.region, 'AR');
    assert.equal(saved.language, 'es');
    assert.ok(saved.gifts.some((g) => g.id === '777001'));
  } finally {
    global.fetch = originalFetch;
    catalog.loadGiftsCatalog();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
