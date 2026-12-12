const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const Matter = require('../dist-app/overlay/matter.min.js');
const jarLogic = require('../dist-app/lib/jar-logic.cjs');
const utils = require('../dist-app/lib/utils.cjs');

const ROOT = path.resolve(__dirname, '..');

test('jar-logic: radios, geometría de paredes (15 muros) y spawn dentro de la boca bajo techo en 800x600 y 560x720', () => {
  assert.ok(utils.computeBaseRadius(1) >= 11);
  assert.ok(utils.computeBaseRadius(1000) > utils.computeBaseRadius(1));
  assert.ok(utils.computeBaseRadius(44999) > utils.computeBaseRadius(1000));

  // Incluso para Universo (44,999) y giftScale alto, el radio respeta <= 98*s para entrar por la boca (210*s)
  for (const scale of [0.5, 1.0, 1.5, 2.0]) {
    const rMin = jarLogic.computeRadius(1, scale, 0.2);
    const rMax = jarLogic.computeRadius(100_000, scale, 3.0);
    assert.ok(rMin >= 8 * scale - 1e-6);
    assert.ok(rMax <= 98 * scale + 1e-6);
    assert.ok(rMax * 2 < 210 * scale, 'El diámetro máximo debe caber en la apertura del cuello');
  }

  for (const [w, h] of [
    [800, 600],
    [560, 720]
  ]) {
    for (const scale of [1.0, 2.0]) {
      const cfg = { scale, xOffset: 0, yOffset: 0 };
      const walls = jarLogic.buildJarWallSpecs(w, h, cfg);
      assert.equal(walls.length, 15);
      const topWall = walls.find((wall) => wall.id === 'safety-top');
      const neckLeft = walls.find((wall) => wall.id === 'neck-left');
      const neckRight = walls.find((wall) => wall.id === 'neck-right');
      assert.ok(topWall && neckLeft && neckRight);

      const ceilingBottom = topWall.y + topWall.height / 2;
      const neckInnerLeft = neckLeft.x + neckLeft.width / 2;
      const neckInnerRight = neckRight.x - neckRight.width / 2;
      const neckTopY = neckLeft.y - neckLeft.height / 2;

      for (const coins of [1, 1000, 44999]) {
        const radius = jarLogic.computeRadius(coins, scale, 1.0);
        for (const sample of [0, 0.5, 1]) {
          const pos = jarLogic.computeSpawnPosition(radius, w, h, cfg, () => sample);
          assert.ok(
            pos.y - radius > ceilingBottom,
            `Spawn superior debe estar debajo del techo (${w}x${h}, scale=${scale}, coins=${coins})`
          );
          assert.ok(pos.y < neckTopY, 'Spawn debe iniciar por encima de la boca');
          assert.ok(
            pos.x - radius >= neckInnerLeft - 0.5 && pos.x + radius <= neckInnerRight + 0.5,
            `SpawnX debe pasar limpio por el cuello (${w}x${h}, scale=${scale}, coins=${coins})`
          );
        }
      }
    }
  }
});

test('jar-logic: planGiftSpheres conserva 100% de monedas sin pérdida incluso en combos enormes o cola saturada', () => {
  const cases = [
    { data: { value: 1, repeatCount: 1, coins: 1 }, slots: 100 },
    { data: { value: 1, repeatCount: 10, coins: 10 }, slots: 100 },
    { data: { value: 1, repeatCount: 99, coins: 99 }, slots: 100 }, // > MAX_PHYSICAL_PER_EVENT (25)
    { data: { value: 7, repeatCount: 53, coins: 371 }, slots: 12 }, // slots < MAX_PHYSICAL_PER_EVENT
    { data: { value: 1000, repeatCount: 3, coins: 3000 }, slots: 2 },
    { data: { value: 44999, repeatCount: 1, coins: 44999 }, slots: 100 },
    { data: { value: 5, repeatCount: 20, coins: 100 }, slots: 0 } // cola llena -> creditDirectly
  ];

  for (const { data, slots } of cases) {
    const plan = jarLogic.planGiftSpheres(data, slots);
    assert.equal(plan.totalCoins, data.coins);
    if (slots === 0) {
      assert.equal(plan.creditDirectly, true);
      assert.equal(plan.spheres.length, 0);
    } else {
      assert.equal(plan.creditDirectly, false);
      assert.ok(plan.spheres.length <= Math.min(data.repeatCount, jarLogic.JAR_CONSTANTS.MAX_PHYSICAL_PER_EVENT, slots));
      const sum = plan.spheres.reduce((acc, s) => acc + s.singleValue, 0);
      assert.equal(sum, data.coins, `Suma exacta de monedas para ${JSON.stringify(data)} con slots=${slots}`);
      assert.equal(plan.spheres[0].isFirstOfCombo, true);
    }
  }
});

test('jar-logic: buildRehydrationPlan reconstruye <=45 esferas sumando exactamente totalCoins incluso con >45 regalos recientes', () => {
  const manyTinyRecent = Array.from({ length: 80 }, (_, idx) => ({
    name: 'Rosa',
    giftId: '5655',
    coins: 1,
    imageUrl: 'https://cdn.example/rose.webp',
    username: `u${idx}`
  }));

  const totals = [0, 1, 7, 45, 46, 123, 1234, 44999, 150000];
  for (const total of totals) {
    const plan = jarLogic.buildRehydrationPlan(total, manyTinyRecent, () => 'https://cdn.example/fallback.webp');
    assert.ok(plan.length <= jarLogic.JAR_CONSTANTS.MAX_REHYDRATE_BODIES);
    const sum = plan.reduce((acc, item) => acc + item.singleValue, 0);
    assert.equal(sum, total, `Rehidratación exacta para totalCoins=${total}`);
  }

  // Verifica que las posiciones de rehidratación caen dentro del cuerpo del frasco
  const pos = jarLogic.computeRehydrationPosition(3, 15, 800, 600, { scale: 1 }, () => 0.5);
  assert.equal(pos.x, 400);
  assert.ok(pos.y > 225 && pos.y < 465);
});

test('jar-logic: reglas de fusión Suika, cola adaptativa, donantes y Studio bg', () => {
  const now = 5000;
  const makeBody = (overrides = {}) => ({
    isStatic: false,
    circleRadius: 15,
    position: { x: 400, y: 380 },
    velocity: { x: 1, y: 2 },
    jarMeta: {
      giftKey: 'id:5655:1',
      mergeTier: 0,
      mergeCount: 1,
      singleValue: 1,
      textureUrl: '',
      mergeReadyAt: now - 10
    },
    ...overrides
  });

  const a = makeBody();
  const b = makeBody({ position: { x: 420, y: 380 } });
  assert.equal(jarLogic.canBodiesMerge(a, b, 1.0, now), true);

  // Cooldown aún no cumplido
  assert.equal(jarLogic.canBodiesMerge(a, b, 1.0, now - 50), false);
  // Distinto tier o giftKey
  assert.equal(jarLogic.canBodiesMerge(a, makeBody({ jarMeta: { ...a.jarMeta, mergeTier: 1 } }), 1.0, now), false);
  assert.equal(jarLogic.canBodiesMerge(a, makeBody({ jarMeta: { ...a.jarMeta, giftKey: 'id:11046:1000' } }), 1.0, now), false);
  // Tope de tier
  assert.equal(
    jarLogic.canBodiesMerge(
      makeBody({ jarMeta: { ...a.jarMeta, mergeTier: jarLogic.JAR_CONSTANTS.MAX_MERGE_TIER } }),
      makeBody({ jarMeta: { ...a.jarMeta, mergeTier: jarLogic.JAR_CONSTANTS.MAX_MERGE_TIER } }),
      1.0,
      now
    ),
    false
  );

  // computeMergeTarget respeta paredes interiores y sube tier/mergeCount
  const merged = jarLogic.computeMergeTarget(
    makeBody({ position: { x: 999, y: 200 } }),
    makeBody({ position: { x: 999, y: 200 } }),
    800,
    600,
    { scale: 1.0 }
  );
  assert.equal(merged.mergeTier, 1);
  assert.equal(merged.mergeCount, 2);
  assert.ok(merged.x <= 400 + 133 - merged.radius + 0.01);
  assert.ok(merged.vy <= 0);

  // Cola adaptativa
  assert.equal(jarLogic.computeQueueDelayMs(5), 200);
  assert.equal(jarLogic.computeQueueDelayMs(30), 90);
  assert.equal(jarLogic.computeQueueDelayMs(60), 55);
  assert.equal(jarLogic.computeQueueDelayMs(120), 28);
  assert.equal(jarLogic.computeQueueDelayMs(250), 16);

  // Donantes (merge en reconexión y acumulación)
  let donors = jarLogic.applyDonorGift([], {
    username: 'Ana',
    displayName: 'Ana',
    avatarUrl: 'javascript:alert(1)',
    coins: 50
  });
  assert.equal(donors[0].avatarUrl, '');
  donors = jarLogic.applyDonorGift(donors, { username: 'ana', coins: 30, avatarUrl: 'https://cdn.example/a.png' });
  assert.equal(donors[0].totalCoins, 80);
  assert.equal(donors[0].avatarUrl, 'https://cdn.example/a.png');

  const mergedDonors = jarLogic.mergeTopDonors(donors, [
    { username: 'ana', totalCoins: 40 }, // menor -> conserva 80
    { username: 'luis', totalCoins: 120, avatarUrl: 'https://cdn.example/l.png' }
  ]);
  assert.equal(mergedDonors[0].username, 'luis');
  assert.equal(mergedDonors[1].totalCoins, 80);

  assert.equal(jarLogic.getRankLimit('top3'), 3);
  assert.equal(jarLogic.getRankLimit('top5'), 5);
  assert.equal(jarLogic.getRankLimit('top10'), 10);

  assert.equal(jarLogic.normalizeStudioBg('GREEN'), 'green');
  assert.equal(jarLogic.normalizeStudioBg('invalid'), 'transparent');
});

test('simulación física real con Matter.js: rosas, combos, galaxias y Universo (44,999) entran al frasco, fusionan estilo Suika sin NaN ni escapes', () => {
  const width = 800;
  const height = 600;
  const cfg = { scale: 1.0, giftScale: 1.0, xOffset: 0, yOffset: 0 };

  const engine = Matter.Engine.create({
    positionIterations: 12,
    velocityIterations: 10,
    constraintIterations: 4,
    enableSleeping: true
  });

  const wallSpecs = jarLogic.buildJarWallSpecs(width, height, cfg);
  const walls = wallSpecs.map((spec) =>
    Matter.Bodies.rectangle(spec.x, spec.y, spec.width, spec.height, {
      isStatic: true,
      angle: spec.angle
    })
  );
  Matter.Composite.add(engine.world, walls);

  const dynamicBodies = [];
  let simNow = 1000;
  let mergeTotal = 0;
  let maxTierReached = 0;
  let rngSeed = 1337;
  const deterministicRng = () => {
    rngSeed = (rngSeed * 16807) % 2147483647;
    return (rngSeed - 1) / 2147483646;
  };

  function spawnSphere({ giftId, giftName, singleValue, radiusOverride, spawnPos, velocity, mergeTier = 0, mergeCount = 1 }) {
    const r = radiusOverride || jarLogic.computeRadius(singleValue, cfg.scale, cfg.giftScale);
    const pos = spawnPos || jarLogic.computeSpawnPosition(r, width, height, cfg, deterministicRng);
    const body = Matter.Bodies.circle(pos.x, pos.y, r, {
      restitution: 0.2,
      friction: 0.2,
      frictionStatic: 1.0,
      density: 0.0015,
      sleepThreshold: 45
    });
    body._merged = false;
    body._removed = false;
    body.jarMeta = {
      giftKey: jarLogic.makeGiftKey({ giftId, giftName }, singleValue),
      mergeTier,
      mergeCount,
      singleValue,
      textureUrl: '',
      mergeReadyAt: simNow + jarLogic.JAR_CONSTANTS.MERGE_COOLDOWN_MS,
      giftId,
      giftName
    };
    if (velocity) Matter.Body.setVelocity(body, velocity);
    Matter.Composite.add(engine.world, body);
    dynamicBodies.push(body);
    while (dynamicBodies.length > jarLogic.JAR_CONSTANTS.MAX_BODIES) {
      const oldest = dynamicBodies.shift();
      oldest._removed = true;
      Matter.Composite.remove(engine.world, oldest);
    }
    return body;
  }

  const handleCollisions = (event) => {
    const pending = [];
    for (const pair of event.pairs) {
      if (!jarLogic.canBodiesMerge(pair.bodyA, pair.bodyB, cfg.scale, simNow)) continue;
      pair.bodyA._merged = true;
      pair.bodyB._merged = true;
      pending.push([pair.bodyA, pair.bodyB]);
    }
    for (const [bodyA, bodyB] of pending) {
      if (bodyA._removed || bodyB._removed) continue;
      bodyA._removed = true;
      bodyB._removed = true;
      const target = jarLogic.computeMergeTarget(bodyA, bodyB, width, height, cfg);
      Matter.Composite.remove(engine.world, bodyA);
      Matter.Composite.remove(engine.world, bodyB);
      const iA = dynamicBodies.indexOf(bodyA);
      if (iA !== -1) dynamicBodies.splice(iA, 1);
      const iB = dynamicBodies.indexOf(bodyB);
      if (iB !== -1) dynamicBodies.splice(iB, 1);
      mergeTotal += 1;
      maxTierReached = Math.max(maxTierReached, target.mergeTier);
      spawnSphere({
        giftId: bodyA.jarMeta.giftId,
        giftName: bodyA.jarMeta.giftName,
        singleValue: bodyA.jarMeta.singleValue,
        radiusOverride: target.radius,
        spawnPos: { x: target.x, y: target.y },
        velocity: { x: target.vx, y: target.vy },
        mergeTier: target.mergeTier,
        mergeCount: target.mergeCount
      });
    }
  };

  Matter.Events.on(engine, 'collisionStart', handleCollisions);
  Matter.Events.on(engine, 'collisionActive', handleCollisions);

  const stepFrames = (frames) => {
    for (let f = 0; f < frames; f += 1) {
      simNow += 1000 / 60;
      Matter.Engine.update(engine, 1000 / 60);
    }
  };

  // 1. Soltar 60 rosas (incluyendo combos)
  for (let i = 0; i < 60; i += 1) {
    spawnSphere({ giftId: '5655', giftName: 'Rosa', singleValue: 1 });
    stepFrames(6);
  }

  // 2. Soltar 3 Galaxias (1000 monedas c/u)
  for (let i = 0; i < 3; i += 1) {
    spawnSphere({ giftId: '11046', giftName: 'Galaxia', singleValue: 1000 });
    stepFrames(35);
  }

  // 3. Soltar 1 Universo (44,999 monedas)
  const universe = spawnSphere({ giftId: '44999_universe', giftName: 'TikTok Universe', singleValue: 44999 });
  stepFrames(240);

  // Verificaciones físicas reales
  assert.ok(mergeTotal >= 10, `Deben ocurrir fusiones Suika reales (ocurrieron ${mergeTotal})`);
  assert.ok(maxTierReached >= 2, `Debe alcanzarse al menos tier 2 de fusión (max=${maxTierReached})`);
  assert.ok(dynamicBodies.length > 0 && dynamicBodies.length <= jarLogic.JAR_CONSTANTS.MAX_BODIES);

  // Universo entró por la boca del frasco (neckTopY = 300 - 145 - 35 = 120)
  assert.ok(
    universe.position.y > 120,
    `Universo debe entrar al frasco por la boca (y=${universe.position.y.toFixed(1)})`
  );

  // Cero NaN y contención estricta dentro del contenedor del frasco (Xc=400, t=145, floor y~505)
  for (const body of dynamicBodies) {
    assert.ok(Number.isFinite(body.position.x) && Number.isFinite(body.position.y), 'Posición finita');
    assert.ok(Number.isFinite(body.velocity.x) && Number.isFinite(body.velocity.y), 'Velocidad finita');
    assert.ok(
      body.position.x >= 400 - 165 && body.position.x <= 400 + 165,
      `Esfera contenida horizontalmente dentro del frasco (x=${body.position.x.toFixed(1)})`
    );
    assert.ok(
      body.position.y <= 530 && body.position.y >= -400,
      `Esfera contenida verticalmente (y=${body.position.y.toFixed(1)})`
    );
  }
});

test('bundles de overlay (overlay.js y jar.js) son ESM válidos sin errores de sintaxis', () => {
  for (const file of ['dist-app/overlay/overlay.js', 'dist-app/overlay/jar.js']) {
    const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
    execFileSync(process.execPath, ['--input-type=module', '--check'], {
      input: source,
      stdio: ['pipe', 'pipe', 'pipe']
    });
  }
});
