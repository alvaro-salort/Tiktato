const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const changelog = require('../dist-app/lib/changelog.cjs');
const store = require('../dist-app/lib/store.cjs');

test('resolveWhatsNew: no se muestra en instalación limpia ni al reabrir la misma versión', () => {
  assert.equal(
    changelog.resolveWhatsNew({
      previousSeenVersion: '',
      currentVersion: '2.2.0',
      isExistingInstall: false
    }),
    null
  );

  assert.equal(
    changelog.resolveWhatsNew({
      previousSeenVersion: '2.2.0',
      currentVersion: '2.2.0',
      isExistingInstall: true
    }),
    null
  );

  assert.equal(
    changelog.resolveWhatsNew({
      previousSeenVersion: 'v2.2.0',
      currentVersion: '2.2.0',
      isExistingInstall: true
    }),
    null
  );
});

test('resolveWhatsNew: se muestra una vez al actualizar desde versión previa o config legacy', () => {
  const fromLegacy = changelog.resolveWhatsNew({
    previousSeenVersion: '',
    currentVersion: '2.2.0',
    isExistingInstall: true
  });
  assert.ok(fromLegacy);
  assert.equal(fromLegacy.version, '2.2.0');
  assert.ok(fromLegacy.items.length >= 2);

  const fromOlder = changelog.resolveWhatsNew({
    previousSeenVersion: '2.1.3',
    currentVersion: '2.2.0',
    isExistingInstall: true
  });
  assert.ok(fromOlder);
  assert.equal(fromOlder.version, '2.2.0');

  assert.equal(
    changelog.resolveWhatsNew({
      previousSeenVersion: '2.2.0',
      currentVersion: '2.2.1',
      isExistingInstall: true
    }),
    null
  );
});

test('store: lastSeenVersion se persiste y normaliza correctamente', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tiktato-changelog-'));
  try {
    const defaults = store.createDefaultConfig();
    assert.equal(defaults.lastSeenVersion, '');

    store.saveConfig(dir, { ...defaults, lastSeenVersion: '  2.2.0  ' });
    const loaded = store.loadConfig(dir);
    assert.equal(loaded.lastSeenVersion, '2.2.0');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
