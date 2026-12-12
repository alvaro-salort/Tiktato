import type { JarDonor, JarRanksOption, JarRecentGift, StudioBg } from '../shared/types';
import { clampNumber, computeBaseRadius, isSafeImageUrl } from '../shared/utils';

export const JAR_CONSTANTS = {
  MAX_BODIES: 250,
  MAX_PHYSICAL_PER_EVENT: 25,
  MAX_QUEUE_LENGTH: 100,
  MAX_MERGE_TIER: 6,
  MERGE_RADIUS_FACTOR: 1.26,
  MERGE_COOLDOWN_MS: 100,
  MAX_REHYDRATE_BODIES: 45,
  MAX_DONORS_TRACKED: 200,
  MAX_IMAGE_CACHE: 120,
  MAX_MERGE_EFFECTS: 40,
  MERGE_EFFECT_DURATION_MS: 280,
  MAX_FAILED_TEXTURES: 300,
  MAX_PROCESSED_EVENTS: 200
} as const;

export interface Vec2 {
  x: number;
  y: number;
}

export interface JarGeometryConfig {
  scale?: number;
  xOffset?: number;
  yOffset?: number;
}

export interface JarWallSpec {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
}

export interface JarBodyMeta {
  giftKey: string;
  mergeTier: number;
  mergeCount: number;
  singleValue: number;
  textureUrl: string;
  mergeReadyAt: number;
  giftId?: string;
  giftName?: string;
}

export interface MergeCandidateBody {
  isStatic?: boolean;
  circleRadius?: number;
  position: Vec2;
  velocity?: Vec2;
  jarMeta?: JarBodyMeta;
  _merged?: boolean;
  _removed?: boolean;
}

export interface MergeTarget {
  x: number;
  y: number;
  radius: number;
  vx: number;
  vy: number;
  mergeTier: number;
  mergeCount: number;
}

export interface GiftKeyInput {
  giftId?: string | number | null;
  giftName?: string;
  name?: string;
}

export interface GiftPlanInput {
  id?: string;
  giftId?: string;
  value?: number;
  coinsPerGift?: number;
  coins?: number;
  repeatCount?: number;
  comboTotal?: number;
  giftName?: string;
  giftPictureUrl?: string;
  username?: string;
  displayName?: string;
  profilePictureUrl?: string;
  test?: boolean;
}

export interface PlannedGiftSphere {
  singleValue: number;
  originalSingleValue: number;
  isFirstOfCombo: boolean;
  comboIndex: number;
  totalCombo: number;
}

export interface GiftSpherePlan {
  spheres: PlannedGiftSphere[];
  totalCoins: number;
  singleValue: number;
  repeatCount: number;
  physicalCount: number;
  creditDirectly: boolean;
}

export interface DonorGiftInput {
  username: string;
  displayName?: string;
  avatarUrl?: string;
  coins: number;
}

export interface RehydrationRecentGift extends Partial<JarRecentGift> {
  giftId?: string;
}

export interface RehydrationSphereSpec {
  singleValue: number;
  giftId: string;
  giftName: string;
  giftPictureUrl: string;
}

const VALID_STUDIO_BGS: readonly StudioBg[] = ['green', 'dark', 'blue', 'magenta', 'transparent'];
const REHYDRATION_DENOMINATIONS: readonly number[] = [
  10_000, 5_000, 1_000, 500, 100, 50, 20, 10, 5, 1
];

export function normalizeStudioBg(bg: unknown): StudioBg {
  const mode = String(bg || 'transparent').trim().toLowerCase();
  return (VALID_STUDIO_BGS as readonly string[]).includes(mode) ? (mode as StudioBg) : 'transparent';
}

/**
 * Physical radius of a gift sphere, clamped to [8*s, 98*s] so every gift
 * fits comfortably through the 210*s jar neck opening.
 */
export function computeRadius(coins: unknown, scale = 1.0, giftScale = 1.0): number {
  const s = clampNumber(scale, 1.0, 0.1, 3.0);
  const gs = clampNumber(giftScale, 1.0, 0.1, 3.0);
  const baseR = computeBaseRadius(coins) * s * gs;
  const minSafeR = 8 * s;
  const maxSafeR = 98 * s;
  return Math.max(minSafeR, Math.min(maxSafeR, baseR));
}

function safeOffset(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Returns the 15 static wall rectangles matching jar-back.svg / jar-front.svg:
 * - 9 jar container walls (neck, shoulders, sides, angled base, floor)
 * - 2 top funnel guides above the mouth
 * - 4 viewport safety walls (with ceiling guaranteed above spawnY)
 */
export function buildJarWallSpecs(
  width: number,
  height: number,
  config: JarGeometryConfig = {}
): JarWallSpec[] {
  const w = Math.max(100, Number(width) || 800);
  const h = Math.max(100, Number(height) || 800);
  const s = clampNumber(config.scale, 1.0, 0.1, 3.0);
  const xOff = safeOffset(config.xOffset);
  const yOff = safeOffset(config.yOffset);

  const Xc = w / 2 + xOff;
  const Yc = h / 2 + yOff;
  const W = 290;
  const H = 320;
  const kr = 30;
  const T = 20;

  const t = (W / 2) * s; // 145 * s
  const a = kr * s; // 30 * s
  const l = H * s; // 320 * s
  const o = T * s; // 20 * s

  const neckTopY = Yc - t - 35 * s;
  const topWallCenterY = Math.min(-350, neckTopY - 300 * s - 25);
  const bottomWallCenterY = Math.max(h + 25, Yc + l / 2 + 120 * s);
  const leftWallX = Math.min(-25, Xc - t - 120 * s);
  const rightWallX = Math.max(w + 25, Xc + t + 120 * s);
  const spanW = Math.max(w * 2, 1600 * s) + Math.abs(xOff) * 2;
  const spanH = Math.max(h * 2, 1600 * s) + Math.abs(yOff) * 2;

  return [
    // 1-2: Cuello superior izquierdo y derecho (apertura interior: 210 * s)
    { id: 'neck-left', x: Xc - t + a, y: Yc - t - 10 * s, width: o, height: 50 * s, angle: 0 },
    { id: 'neck-right', x: Xc + t - a, y: Yc - t - 10 * s, width: o, height: 50 * s, angle: 0 },
    // 3-4: Hombros inclinados (±45°)
    {
      id: 'shoulder-left',
      x: Xc - t + 15 * s,
      y: Yc - t + 25 * s,
      width: o,
      height: 50 * s,
      angle: Math.PI / 4
    },
    {
      id: 'shoulder-right',
      x: Xc + t - 15 * s,
      y: Yc - t + 25 * s,
      width: o,
      height: 50 * s,
      angle: -Math.PI / 4
    },
    // 5-6: Paredes verticales del cuerpo
    { id: 'wall-left', x: Xc - t, y: Yc + 25 * s, width: o, height: l - 50 * s, angle: 0 },
    { id: 'wall-right', x: Xc + t, y: Yc + 25 * s, width: o, height: l - 50 * s, angle: 0 },
    // 7-8: Bases inclinadas (±45°)
    {
      id: 'base-left',
      x: Xc - t + 15 * s,
      y: Yc + l / 2 + 15 * s,
      width: o,
      height: 50 * s,
      angle: -Math.PI / 4
    },
    {
      id: 'base-right',
      x: Xc + t - 15 * s,
      y: Yc + l / 2 + 15 * s,
      width: o,
      height: 50 * s,
      angle: Math.PI / 4
    },
    // 9: Suelo inferior del frasco
    { id: 'floor', x: Xc, y: Yc + l / 2 + 45 * s, width: (W - 25) * s, height: 2 * o, angle: 0 },

    // 10-11: Embudos invisibles superiores que guían rebotes hacia la boca
    {
      id: 'funnel-left',
      x: Xc - 150 * s,
      y: Yc - t - 80 * s,
      width: o,
      height: 120 * s,
      angle: -Math.PI / 6
    },
    {
      id: 'funnel-right',
      x: Xc + 150 * s,
      y: Yc - t - 80 * s,
      width: o,
      height: 120 * s,
      angle: Math.PI / 6
    },

    // 12-15: Límites de seguridad de pantalla
    { id: 'safety-bottom', x: w / 2, y: bottomWallCenterY, width: spanW, height: 50, angle: 0 },
    { id: 'safety-top', x: w / 2, y: topWallCenterY, width: spanW, height: 50, angle: 0 },
    { id: 'safety-left', x: leftWallX, y: h / 2, width: 50, height: spanH, angle: 0 },
    { id: 'safety-right', x: rightWallX, y: h / 2, width: 50, height: spanH, angle: 0 }
  ];
}

/**
 * Guarantees spawnX falls inside the 210*s neck opening and spawnY is strictly
 * below the top safety ceiling and above the neck rim.
 */
export function computeSpawnPosition(
  radius: number,
  width: number,
  height: number,
  config: JarGeometryConfig = {},
  rng: () => number = Math.random
): Vec2 {
  const w = Math.max(100, Number(width) || 800);
  const h = Math.max(100, Number(height) || 800);
  const s = clampNumber(config.scale, 1.0, 0.1, 3.0);
  const xOff = safeOffset(config.xOffset);
  const yOff = safeOffset(config.yOffset);
  const Xc = w / 2 + xOff;
  const Yc = h / 2 + yOff;
  const t = 145 * s;

  const halfGap = 105 * s;
  const safeMargin = Math.max(0, halfGap - radius - 4 * s);
  const sample = clampNumber(rng(), 0.5, 0, 1);

  const spawnX = safeMargin > 0 ? Xc - safeMargin + sample * (2 * safeMargin) : Xc;
  const neckTopY = Yc - t - 35 * s;
  const spawnY = neckTopY - 45 * s - radius;

  return { x: spawnX, y: spawnY };
}

/**
 * Computes an interior spawn position when rehydrating spheres on OBS reload.
 */
export function computeRehydrationPosition(
  index: number,
  radius: number,
  width: number,
  height: number,
  config: JarGeometryConfig = {},
  rng: () => number = Math.random
): Vec2 {
  const w = Math.max(100, Number(width) || 800);
  const h = Math.max(100, Number(height) || 800);
  const s = clampNumber(config.scale, 1.0, 0.1, 3.0);
  const xOff = safeOffset(config.xOffset);
  const yOff = safeOffset(config.yOffset);
  const Xc = w / 2 + xOff;
  const Yc = h / 2 + yOff;

  const maxOffset = Math.max(0, 110 * s - radius);
  const sample = clampNumber(rng(), 0.5, 0, 1);
  const jitterX = maxOffset > 0 ? (sample * 2 - 1) * maxOffset : 0;

  const minY = Yc - 75 * s + radius;
  const maxY = Yc + 165 * s - radius;
  const rowY = maxY - (index % 6) * Math.min(28 * s, Math.max(8, radius * 1.4));
  const spawnY = minY <= maxY ? Math.max(minY, Math.min(maxY, rowY)) : Yc;

  return { x: Xc + jitterX, y: spawnY };
}

export function makeGiftKey(item: GiftKeyInput | null | undefined, singleValue: number): string {
  const rawId =
    item?.giftId !== undefined && item?.giftId !== null ? String(item.giftId).trim() : '';
  const rawName = String(item?.giftName || item?.name || 'gift').trim().toLowerCase();
  const base = rawId && rawId !== '0' ? `id:${rawId}` : `name:${rawName}`;
  return `${base}:${singleValue}`;
}

export function getMaxMergeRadius(scale = 1.0): number {
  const s = clampNumber(scale, 1.0, 0.1, 3.0);
  return 90 * s;
}

export function canBodiesMerge(
  bodyA: MergeCandidateBody | null | undefined,
  bodyB: MergeCandidateBody | null | undefined,
  scale = 1.0,
  now = Date.now()
): boolean {
  if (!bodyA || !bodyB || bodyA === bodyB) return false;
  if (bodyA.isStatic || bodyB.isStatic) return false;
  if (bodyA._merged || bodyB._merged || bodyA._removed || bodyB._removed) return false;

  const metaA = bodyA.jarMeta;
  const metaB = bodyB.jarMeta;
  if (!metaA || !metaB) return false;
  if (metaA.giftKey !== metaB.giftKey) return false;
  if (metaA.mergeTier !== metaB.mergeTier) return false;
  if (metaA.mergeTier >= JAR_CONSTANTS.MAX_MERGE_TIER) return false;
  if (now < metaA.mergeReadyAt || now < metaB.mergeReadyAt) return false;

  const maxAllowedR = getMaxMergeRadius(scale);
  const currentMaxR = Math.max(bodyA.circleRadius || 0, bodyB.circleRadius || 0);
  if (currentMaxR >= maxAllowedR - 0.5) return false;

  return true;
}

export function computeMergeTarget(
  bodyA: MergeCandidateBody,
  bodyB: MergeCandidateBody,
  width: number,
  height: number,
  config: JarGeometryConfig = {}
): MergeTarget {
  const w = Math.max(100, Number(width) || 800);
  const h = Math.max(100, Number(height) || 800);
  const s = clampNumber(config.scale, 1.0, 0.1, 3.0);
  const xOff = safeOffset(config.xOffset);
  const yOff = safeOffset(config.yOffset);
  const Xc = w / 2 + xOff;
  const Yc = h / 2 + yOff;

  const maxAllowedR = getMaxMergeRadius(s);
  const baseR = Math.max(bodyA.circleRadius || 11, bodyB.circleRadius || 11);
  const radius = Math.min(maxAllowedR, baseR * JAR_CONSTANTS.MERGE_RADIUS_FACTOR);

  const rawMidX = (bodyA.position.x + bodyB.position.x) / 2;
  const rawMidY = (bodyA.position.y + bodyB.position.y) / 2;
  const halfInnerW = rawMidY < Yc - 115 * s ? 104 * s : 133 * s;
  const minX = Xc - halfInnerW + radius;
  const maxX = Xc + halfInnerW - radius;
  const x = minX <= maxX ? Math.max(minX, Math.min(maxX, rawMidX)) : Xc;
  const y = Math.min(Yc + 184 * s - radius, rawMidY);

  const vx = ((bodyA.velocity?.x || 0) + (bodyB.velocity?.x || 0)) * 0.15;
  const vy = Math.min(0, ((bodyA.velocity?.y || 0) + (bodyB.velocity?.y || 0)) * 0.15);

  const tierA = bodyA.jarMeta?.mergeTier ?? 0;
  const countA = bodyA.jarMeta?.mergeCount ?? 1;
  const countB = bodyB.jarMeta?.mergeCount ?? 1;

  return {
    x,
    y,
    radius,
    vx,
    vy,
    mergeTier: tierA + 1,
    mergeCount: countA + countB
  };
}

export function computeQueueDelayMs(queueLength: number): number {
  const len = Math.max(0, Number(queueLength) || 0);
  if (len > 200) return 16;
  if (len > 100) return 28;
  if (len > 50) return 55;
  if (len > 20) return 90;
  return 200;
}

/**
 * Splits a gift combo into at most min(repeatCount, MAX_PHYSICAL_PER_EVENT, availableSlots)
 * physical spheres while preserving 100% of totalCoins with zero rounding loss.
 */
export function planGiftSpheres(data: GiftPlanInput, availableSlots: number): GiftSpherePlan {
  const repeatCount = Math.max(1, Math.round(Number(data?.repeatCount) || 1));
  const rawCoins = Number(data?.coins);
  const rawValue = Number(data?.value || data?.coinsPerGift);
  const derivedSingle =
    Number.isFinite(rawValue) && rawValue > 0
      ? rawValue
      : Number.isFinite(rawCoins) && rawCoins > 0
        ? Math.round(rawCoins / repeatCount)
        : 1;
  const singleValue = Math.max(1, Math.round(derivedSingle || 1));
  const computedTotal = singleValue * repeatCount;
  const totalCoins = Math.max(
    computedTotal,
    Number.isFinite(rawCoins) && rawCoins > 0 ? Math.round(rawCoins) : computedTotal
  );

  const safeSlots = Math.max(0, Math.floor(Number(availableSlots) || 0));
  const physicalCount = Math.min(repeatCount, JAR_CONSTANTS.MAX_PHYSICAL_PER_EVENT, safeSlots);

  if (physicalCount <= 0) {
    return {
      spheres: [],
      totalCoins,
      singleValue,
      repeatCount,
      physicalCount: 0,
      creditDirectly: true
    };
  }

  const basePerSphere = Math.floor(totalCoins / physicalCount);
  let remainder = totalCoins - basePerSphere * physicalCount;
  const spheres: PlannedGiftSphere[] = [];

  for (let i = 0; i < physicalCount; i += 1) {
    const extra = remainder > 0 ? 1 : 0;
    if (remainder > 0) remainder -= 1;
    spheres.push({
      singleValue: Math.max(1, basePerSphere + extra),
      originalSingleValue: singleValue,
      isFirstOfCombo: i === 0,
      comboIndex: i + 1,
      totalCombo: repeatCount
    });
  }

  return {
    spheres,
    totalCoins,
    singleValue,
    repeatCount,
    physicalCount,
    creditDirectly: false
  };
}

export function getRankLimit(numberOfRanks: JarRanksOption | string | undefined): number {
  if (numberOfRanks === 'top3') return 3;
  if (numberOfRanks === 'top10') return 10;
  return 5;
}

export function mergeTopDonors(
  current: readonly JarDonor[],
  incoming: readonly Partial<JarDonor>[]
): JarDonor[] {
  const byKey = new Map<string, JarDonor>();

  for (const donor of current) {
    if (!donor || !donor.username) continue;
    const key = donor.username.toLowerCase();
    byKey.set(key, {
      username: donor.username,
      displayName: donor.displayName || donor.username,
      avatarUrl: isSafeImageUrl(donor.avatarUrl) ? String(donor.avatarUrl).trim() : '',
      totalCoins: Math.max(0, Number(donor.totalCoins) || 0)
    });
  }

  if (Array.isArray(incoming)) {
    for (const donor of incoming) {
      if (!donor || typeof donor !== 'object' || !donor.username) continue;
      const username = String(donor.username).trim();
      if (!username) continue;
      const key = username.toLowerCase();
      const incomingCoins = Math.max(0, Number(donor.totalCoins) || 0);
      const safeAvatar = isSafeImageUrl(donor.avatarUrl) ? String(donor.avatarUrl).trim() : '';
      const existing = byKey.get(key);
      if (existing) {
        existing.totalCoins = Math.max(existing.totalCoins, incomingCoins);
        if (donor.displayName) existing.displayName = donor.displayName;
        if (safeAvatar) existing.avatarUrl = safeAvatar;
      } else {
        byKey.set(key, {
          username,
          displayName: donor.displayName || username,
          avatarUrl: safeAvatar,
          totalCoins: incomingCoins
        });
      }
    }
  }

  return Array.from(byKey.values())
    .sort((a, b) => b.totalCoins - a.totalCoins)
    .slice(0, JAR_CONSTANTS.MAX_DONORS_TRACKED);
}

export function applyDonorGift(
  current: readonly JarDonor[],
  gift: DonorGiftInput
): JarDonor[] {
  const username = String(gift?.username || '').trim();
  if (!username) return current.map((d) => ({ ...d }));

  const coins = Math.max(0, Number(gift.coins) || 0);
  const safeAvatar = isSafeImageUrl(gift.avatarUrl) ? String(gift.avatarUrl).trim() : '';
  const key = username.toLowerCase();
  const next: JarDonor[] = current.map((d) => ({ ...d }));
  const existing = next.find((d) => d.username.toLowerCase() === key);

  if (existing) {
    existing.totalCoins += coins;
    if (gift.displayName) existing.displayName = gift.displayName;
    if (safeAvatar) existing.avatarUrl = safeAvatar;
  } else {
    next.push({
      username,
      displayName: gift.displayName || username,
      avatarUrl: safeAvatar,
      totalCoins: coins
    });
  }

  return next
    .sort((a, b) => b.totalCoins - a.totalCoins)
    .slice(0, JAR_CONSTANTS.MAX_DONORS_TRACKED);
}

/**
 * Reconstructs <= MAX_REHYDRATE_BODIES (45) spheres whose values sum to
 * `totalCoins` without losing a single coin (even if recentGifts has >45 tiny entries).
 */
export function buildRehydrationPlan(
  totalCoins: number,
  recentGifts: readonly RehydrationRecentGift[] = [],
  resolveFallbackUrl?: (giftId?: string, giftName?: string) => string
): RehydrationSphereSpec[] {
  let remaining = Math.max(0, Math.round(Number(totalCoins) || 0));
  if (remaining <= 0) return [];

  const maxBodies = JAR_CONSTANTS.MAX_REHYDRATE_BODIES;
  const plan: RehydrationSphereSpec[] = [];
  const recent = Array.isArray(recentGifts) ? recentGifts : [];
  const fallbackTextures = recent
    .map((g) => (isSafeImageUrl(g?.imageUrl) ? String(g.imageUrl).trim() : ''))
    .filter(Boolean);

  for (const gift of recent) {
    if (plan.length >= maxBodies || remaining <= 0) break;
    const giftCoins = Math.max(1, Math.round(Number(gift?.coins) || 1));
    if (giftCoins > remaining) continue;
    // Reserve the final slot for the denomination pass if this gift wouldn't finish remaining coins.
    if (plan.length === maxBodies - 1 && giftCoins < remaining) {
      break;
    }
    const safeUrl = isSafeImageUrl(gift?.imageUrl)
      ? String(gift.imageUrl).trim()
      : resolveFallbackUrl?.(gift?.giftId, gift?.name) || '';
    plan.push({
      singleValue: giftCoins,
      giftId: gift?.giftId || '',
      giftName: gift?.name || 'Regalo',
      giftPictureUrl: safeUrl
    });
    remaining -= giftCoins;
  }

  while (remaining > 0 && plan.length < maxBodies) {
    const slotsLeft = maxBodies - plan.length;
    let chosen = 1;
    if (slotsLeft === 1) {
      chosen = remaining;
    } else {
      for (const denom of REHYDRATION_DENOMINATIONS) {
        if (remaining >= denom && (remaining / denom >= 3 || denom === 1 || slotsLeft <= 8)) {
          chosen = denom;
          break;
        }
      }
    }
    const sampleTexture =
      fallbackTextures.length > 0
        ? fallbackTextures[plan.length % fallbackTextures.length]
        : resolveFallbackUrl?.('5655', 'Rosa') || '';

    plan.push({
      singleValue: chosen,
      giftId: '5655',
      giftName: 'Rosa',
      giftPictureUrl: sampleTexture
    });
    remaining -= chosen;
  }

  return plan;
}
