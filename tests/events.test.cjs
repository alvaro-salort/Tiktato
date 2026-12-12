const test = require('node:test');
const assert = require('node:assert/strict');

const events = require('../dist-app/lib/events.cjs');

const BASE_RULES = [
  {
    id: 'rule_rosa',
    eventType: 'gift',
    giftId: '5655',
    giftName: 'Rosa',
    minCoins: 1,
    soundId: 'sound_rosa',
    volume: 1,
    cooldownSeconds: 0,
    enabled: true,
    order: 0
  },
  {
    id: 'rule_gift_default',
    eventType: 'gift',
    giftName: '',
    minCoins: 1,
    soundId: 'builtin:coin',
    volume: 1,
    cooldownSeconds: 0,
    enabled: true,
    order: 1
  },
  {
    id: 'rule_follow',
    eventType: 'follow',
    giftName: '',
    minCoins: 0,
    soundId: 'builtin:chime',
    volume: 0.9,
    cooldownSeconds: 5,
    enabled: true,
    order: 2
  }
];

function makePipeline() {
  return events.createEventPipeline({
    resolveSound: (soundId) => ({
      id: soundId,
      name: soundId === 'sound_rosa' ? 'Rosa Custom' : soundId,
      kind: soundId.startsWith('builtin:') ? 'builtin' : 'file',
      key: soundId.replace('builtin:', ''),
      url: soundId.startsWith('builtin:') ? '' : `http://127.0.0.1:3477/sounds/${soundId}.mp3`
    })
  });
}

function makeGiftEvent(overrides = {}) {
  return events.normalizeTikTokEvent(
    'gift',
    {
      user: { userId: 'u1', uniqueId: 'alice', nickname: 'Alice' },
      common: { msgId: overrides.msgId ?? 'm1' },
      giftId: overrides.giftId ?? '5655',
      gift: { id: overrides.giftId ?? '5655', name: overrides.giftName ?? 'Rose', diamondCount: overrides.coinsPerGift ?? 1, type: overrides.giftType ?? 1 },
      repeatCount: overrides.repeatCount ?? 1,
      repeatEnd: overrides.repeatEnd ?? 0,
      groupId: overrides.groupId ?? 'g1',
      ...(overrides.test ? { test: true } : {})
    },
    overrides.now ?? 1000
  );
}

test('createEventPipeline: cero doble sonido y cero doble TTS en las 4 combinaciones de streak (regalo único en 2 paquetes + cierre duplicado)', () => {
  const combinations = [
    { soundsPlayEveryStreak: true, ttsPlayEveryStreak: true },
    { soundsPlayEveryStreak: true, ttsPlayEveryStreak: false },
    { soundsPlayEveryStreak: false, ttsPlayEveryStreak: true },
    { soundsPlayEveryStreak: false, ttsPlayEveryStreak: false }
  ];

  for (const combo of combinations) {
    const pipeline = makePipeline();
    const cfg = {
      rules: BASE_RULES,
      soundsPlayEveryStreak: combo.soundsPlayEveryStreak,
      ttsPlayEveryStreak: combo.ttsPlayEveryStreak
    };

    // Paquete 1: repeatCount 1, repeatEnd 0 (en curso)
    const r1 = pipeline.process(makeGiftEvent({ repeatCount: 1, repeatEnd: 0 }), cfg, 1000);
    // Paquete 2: repeatCount 1, repeatEnd 1 (cierre del mismo regalo)
    const r2 = pipeline.process(makeGiftEvent({ repeatCount: 1, repeatEnd: 1 }), cfg, 1300);
    // Paquete 3: cierre duplicado dentro de 4s
    const r3 = pipeline.process(makeGiftEvent({ repeatCount: 1, repeatEnd: 1 }), cfg, 1800);

    const soundRepeats = [r1, r2, r3].reduce((acc, r) => acc + (r.alert ? r.alert.sound.repeat : 0), 0);
    const ttsTriggers = [r1, r2, r3].filter((r) => !r.ttsSuppress).length;
    const jarTotalCoins = [r1, r2, r3].reduce((acc, r) => acc + r.jarCoinsAdded, 0);

    assert.equal(soundRepeats, 1, `Sonidos totales debe ser 1 para ${JSON.stringify(combo)}`);
    assert.equal(ttsTriggers, 1, `TTS totales debe ser 1 para ${JSON.stringify(combo)}`);
    assert.equal(jarTotalCoins, 1, `Jar coins totales debe ser 1 para ${JSON.stringify(combo)}`);
    assert.equal(r3.streak.isDuplicateClosing, true);
  }
});

test('createEventPipeline: combo 1->2->5->cierre(5)->cierre duplicado(5) conserva deltas exactos en las 4 combinaciones', () => {
  const combinations = [
    { soundsPlayEveryStreak: true, ttsPlayEveryStreak: true, expectedSoundHits: 5, expectedTtsEvents: 3 },
    { soundsPlayEveryStreak: true, ttsPlayEveryStreak: false, expectedSoundHits: 5, expectedTtsEvents: 1 },
    { soundsPlayEveryStreak: false, ttsPlayEveryStreak: true, expectedSoundHits: 1, expectedTtsEvents: 3 },
    { soundsPlayEveryStreak: false, ttsPlayEveryStreak: false, expectedSoundHits: 1, expectedTtsEvents: 1 }
  ];

  for (const combo of combinations) {
    const pipeline = makePipeline();
    const cfg = {
      rules: BASE_RULES,
      soundsPlayEveryStreak: combo.soundsPlayEveryStreak,
      ttsPlayEveryStreak: combo.ttsPlayEveryStreak
    };

    const results = [
      pipeline.process(makeGiftEvent({ repeatCount: 1, repeatEnd: 0 }), cfg, 1000),
      pipeline.process(makeGiftEvent({ repeatCount: 2, repeatEnd: 0 }), cfg, 1200),
      pipeline.process(makeGiftEvent({ repeatCount: 5, repeatEnd: 0 }), cfg, 1500),
      pipeline.process(makeGiftEvent({ repeatCount: 5, repeatEnd: 1 }), cfg, 2100),
      pipeline.process(makeGiftEvent({ repeatCount: 5, repeatEnd: 1 }), cfg, 2500)
    ];

    const soundHits = results.reduce((sum, r) => sum + (r.alert ? r.alert.sound.repeat : 0), 0);
    const ttsEvents = results.filter((r) => !r.ttsSuppress).length;
    const jarDeltaSum = results.reduce((sum, r) => sum + r.jarDelta, 0);
    const jarNewStreakCount = results.filter((r) => r.jarIsNewStreak).length;

    assert.equal(soundHits, combo.expectedSoundHits, `soundHits mismatch for ${JSON.stringify(combo)}`);
    assert.equal(ttsEvents, combo.expectedTtsEvents, `ttsEvents mismatch for ${JSON.stringify(combo)}`);
    assert.equal(jarDeltaSum, 5);
    assert.equal(jarNewStreakCount, 1);
    assert.equal(results[4].streak.isDuplicateClosing, true);
  }
});

test('createStreakTracker: distinto groupId/msgId, cantidad menor tras cierre y expiración a los 60s', () => {
  const tracker = events.createStreakTracker();

  // Primer regalo cerrado
  const a1 = tracker.process({ userId: 'u1', giftId: '5655', groupId: 'g1', msgId: 'm1', repeatCount: 3, repeatEnd: true }, 1000);
  assert.equal(a1.isNewStreak, true);
  assert.equal(a1.delta, 3);

  // Mismo groupId/msgId/repeatCount en <4s -> cierre duplicado
  const dup = tracker.process({ userId: 'u1', giftId: '5655', groupId: 'g1', msgId: 'm1', repeatCount: 3, repeatEnd: true }, 2000);
  assert.equal(dup.isDuplicateClosing, true);
  assert.equal(dup.delta, 0);

  // Distinto groupId dentro de 4s -> NUEVA racha
  const diffGroup = tracker.process({ userId: 'u1', giftId: '5655', groupId: 'g2', msgId: 'm1', repeatCount: 3, repeatEnd: true }, 2500);
  assert.equal(diffGroup.isDuplicateClosing, false);
  assert.equal(diffGroup.isNewStreak, true);
  assert.equal(diffGroup.delta, 3);

  // Distinto msgId dentro de 4s -> NUEVA racha
  const diffMsg = tracker.process({ userId: 'u1', giftId: '5655', groupId: 'g2', msgId: 'm2', repeatCount: 3, repeatEnd: true }, 3000);
  assert.equal(diffMsg.isDuplicateClosing, false);
  assert.equal(diffMsg.isNewStreak, true);
  assert.equal(diffMsg.delta, 3);

  // Cantidad menor tras cierre dentro de 4s -> NUEVA racha (no cierre duplicado)
  const smaller = tracker.process({ userId: 'u1', giftId: '5655', groupId: 'g2', msgId: 'm2', repeatCount: 1, repeatEnd: true }, 3200);
  assert.equal(smaller.isDuplicateClosing, false);
  assert.equal(smaller.isNewStreak, true);
  assert.equal(smaller.delta, 1);

  // Expiración stale tras STREAK_STALE_MS (60s)
  assert.equal(tracker.streaks.size, 1);
  tracker.process({ userId: 'u2', giftId: '5655', repeatCount: 1, repeatEnd: true }, 3200 + events.STREAK_STALE_MS + 1);
  assert.equal(tracker.streaks.has('u1:5655'), false);
  assert.equal(tracker.streaks.has('u2:5655'), true);
});

test('normalizeTikTokEvent nunca marca regalos reales como test por nombre ("Test Rose", "Prueba", "Cutest", etc.)', () => {
  const suspiciousNames = ['Test Rose', 'Rosa de prueba', 'Prueba', 'Cutest Cat', 'Greatest Fan', 'Contest Trophy'];
  for (const name of suspiciousNames) {
    const evt = events.normalizeTikTokEvent('gift', {
      user: { userId: 'u1', uniqueId: 'viewer' },
      giftId: '999999',
      gift: { id: '999999', name, diamondCount: 5 },
      repeatCount: 1,
      repeatEnd: 1
    });
    assert.equal(evt.test, false, `"${name}" sin flag explícito jamás debe marcarse test: true`);
  }

  const explicitTest = events.normalizeTikTokEvent('gift', {
    user: { userId: 'u1', uniqueId: 'viewer' },
    gift: { name: 'Rosa' },
    test: true
  });
  assert.equal(explicitTest.test, true);
  assert.equal(explicitTest.giftId, '5655');
  assert.equal(explicitTest.coins, 1);

  // Traducción inglés -> español en regalo real usando el catálogo
  const translated = events.normalizeTikTokEvent('gift', {
    user: { userId: 'u1', uniqueId: 'viewer' },
    giftId: '5655',
    gift: { id: '5655', name: 'Rose', diamondCount: 1 },
    repeatCount: 2,
    repeatEnd: 1
  });
  assert.equal(translated.giftName, 'Rosa');
  assert.equal(translated.giftNameRaw, 'Rose');
  assert.equal(translated.coins, 2);
});

test('userInfo y normalizeTikTokEvent extraen roles, badges, niveles, imDelete, barrage, subNotify y member', () => {
  const info = events.userInfo(
    {
      userId: '42',
      uniqueId: 'vip_mod',
      nickname: 'VIP Mod',
      avatarThumb: { urlList: ['https://cdn.example/avatar.webp'] },
      followInfo: { followStatus: 2 },
      badgeList: [
        { badgeScene: 1 },
        { badgeScene: 4 },
        { badgeScene: 6, logExtra: { level: 2 } },
        { badgeScene: 8, combineBadge: { strValue: 'Lv 17' } },
        { badgeScene: 10, stringBadge: { strValue: '8' } }
      ]
    },
    {}
  );
  assert.equal(info.isModerator, true);
  assert.equal(info.isSubscriber, true);
  assert.equal(info.isSuperFan, true);
  assert.equal(info.isFriend, true);
  assert.equal(info.isFollower, true);
  assert.equal(info.isGifter, true);
  assert.equal(info.gifterLevel, 17);
  assert.equal(info.memberLevel, 8);
  assert.equal(info.topViewerRank, 2);
  assert.equal(info.avatarUrl, 'https://cdn.example/avatar.webp');

  const del = events.normalizeTikTokEvent('imDelete', {
    deleteMsgIdsList: ['100', '200'],
    deleteUserIdsList: ['u9']
  });
  assert.equal(del.type, 'imDelete');
  assert.deepEqual(del.deleteMsgIds, ['100', '200']);
  assert.deepEqual(del.deleteUserIds, ['u9']);

  const barrage = events.normalizeTikTokEvent('barrage', {
    user: { userId: 'u5', uniqueId: 'fan' },
    common: { msgId: 'b1', createTime: 1700000000 },
    content: 'Mensaje destacado'
  });
  assert.equal(barrage.type, 'chat');
  assert.equal(barrage.isHighlighted, true);
  assert.equal(barrage.comment, 'Mensaje destacado');
  assert.equal(barrage.createTime, 1700000000000);

  const sub = events.normalizeTikTokEvent('subNotify', { user: { uniqueId: 'sub1' }, subMonth: 3 });
  assert.equal(sub.type, 'subscribe');
  assert.equal(sub.isSubscriber, true);
  assert.equal(sub.subMonth, 3);

  const join = events.normalizeTikTokEvent('member', { user: { uniqueId: 'guest' } });
  assert.equal(join.type, 'join');

  assert.equal(events.normalizeTikTokEvent('unknown_event', {}), null);
});

test('selectRule prioriza especificidad, respeta cooldown y permite bypass durante combo activo con cierre posterior', () => {
  const rules = [
    {
      id: 'rule_generic',
      eventType: 'gift',
      giftName: '',
      minCoins: 1,
      soundId: 'builtin:coin',
      volume: 1,
      cooldownSeconds: 0,
      enabled: true,
      order: 0
    },
    {
      id: 'rule_high_coins',
      eventType: 'gift',
      giftName: '',
      minCoins: 500,
      soundId: 'builtin:horn',
      volume: 1,
      cooldownSeconds: 0,
      enabled: true,
      order: 1
    },
    {
      id: 'rule_rosa_id',
      eventType: 'gift',
      giftId: '5655',
      giftName: 'Rosa',
      minCoins: 1,
      soundId: 'sound_rosa',
      volume: 1,
      cooldownSeconds: 10,
      enabled: true,
      order: 2
    },
    {
      id: 'rule_disabled',
      eventType: 'gift',
      giftId: '11046',
      giftName: 'Galaxia',
      minCoins: 1,
      soundId: 'builtin:drum',
      volume: 1,
      cooldownSeconds: 0,
      enabled: false,
      order: 0
    }
  ];

  const pipeline = makePipeline();

  // Especificidad: giftId (5655) gana sobre generic; Galaxia desactivada cae a minCoins 500
  const galaxyEvt = makeGiftEvent({ giftId: '11046', giftName: 'Galaxy', coinsPerGift: 1000, repeatCount: 1, repeatEnd: 1 });
  const chosenGalaxy = events.selectRule(rules, galaxyEvt, new Map(), 1000);
  assert.equal(chosenGalaxy.id, 'rule_high_coins');

  // Combo activo en rule_rosa_id con cooldown 10s:
  // t=1000 golpe 1 -> suena y entra a combo activo
  const t1 = pipeline.process(makeGiftEvent({ repeatCount: 1, repeatEnd: 0 }), { rules, soundsPlayEveryStreak: true }, 1000);
  assert.equal(t1.alert?.ruleId, 'rule_rosa_id');
  // t=2000 golpe 2 del mismo combo -> bypass de cooldown!
  const t2 = pipeline.process(makeGiftEvent({ repeatCount: 2, repeatEnd: 0 }), { rules, soundsPlayEveryStreak: true }, 2000);
  assert.equal(t2.alert?.ruleId, 'rule_rosa_id');
  // t=3000 cierre con delta 0 -> suprimido y finaliza el cooldown activo en t=3000
  const t3 = pipeline.process(makeGiftEvent({ repeatCount: 2, repeatEnd: 1 }), { rules, soundsPlayEveryStreak: true }, 3000);
  assert.equal(t3.alert, null);
  // t=5000 nueva racha del mismo usuario (<10s desde t=3000) -> rule_rosa_id en cooldown, cae a rule_generic
  const t4 = pipeline.process(makeGiftEvent({ groupId: 'g2', msgId: 'm2', repeatCount: 1, repeatEnd: 1 }), { rules, soundsPlayEveryStreak: true }, 5000);
  assert.equal(t4.alert?.ruleId, 'rule_generic');
  // t=14000 (>10s desde t=3000) -> rule_rosa_id disponible de nuevo
  const t5 = pipeline.process(makeGiftEvent({ groupId: 'g3', msgId: 'm3', repeatCount: 1, repeatEnd: 1 }), { rules, soundsPlayEveryStreak: true }, 14000);
  assert.equal(t5.alert?.ruleId, 'rule_rosa_id');
});

test('giftMatches, markPlayed acotado y buildAlert safeguards', () => {
  assert.equal(events.giftMatches('rosa', 'Rose'), true);
  assert.equal(events.giftMatches('corazon*', 'Corazón coreano'), true);
  assert.equal(events.giftMatches('rosa', 'Rosa de prueba'), true);
  assert.equal(events.giftMatches('galaxia', 'Rosa'), false);

  const cooldowns = new Map();
  for (let i = 0; i < 15; i += 1) {
    events.markPlayed({ id: 'rule_1' }, { type: 'follow', userId: `u_${i}` }, cooldowns, 1000 + i, 5);
  }
  assert.equal(cooldowns.size, 5);

  const suppressed = events.buildAlert(
    { type: 'gift', username: 'u', giftName: 'Rosa', coins: 1, repeatCount: 1, streakDelta: 0 },
    BASE_RULES[0],
    { sound: { id: 'builtin:coin', name: 'Moneda', kind: 'builtin', key: 'coin' } }
  );
  assert.equal(suppressed, null);

  const built = events.buildAlert(
    { type: 'gift', username: 'u', giftName: 'Rosa', coins: 3, repeatCount: 3, streakDelta: 3 },
    BASE_RULES[0],
    { sound: { id: 'builtin:coin', name: 'Moneda', kind: 'builtin', key: 'coin' }, playEveryStreak: true }
  );
  assert.equal(built.sound.repeat, 3);
  assert.equal(built.streakDelta, 3);
});
