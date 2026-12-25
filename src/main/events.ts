import { t, type AppLocale } from '../shared/i18n';
import type { TestEventInput } from '../shared/ipc';
import type {
  AlertPayload,
  AlertRule,
  EventType,
  JarConfig,
  NormalizedEvent,
  PlayableSound,
  StreamEvent
} from '../shared/types';
import { EVENT_TYPES, normalizeGiftText, stripCoinSuffix } from '../shared/utils';
import {
  findGiftById,
  findGiftByName,
  getDefaultGiftPtName,
  getEquivalentGiftNames
} from './gifts-catalog';
import { shouldPassJarFilter } from './store';

export const STREAK_STALE_MS = 60_000;
export const CLOSING_WINDOW_MS = 4_000;
export const MAX_COOLDOWN_ENTRIES = 2000;
const ACTIVE_COMBO_STALE_MS = 60_000;

// --- Single StreakTracker ---

export interface StreakInput {
  userId?: string;
  username?: string;
  giftId?: string;
  giftName?: string;
  groupId?: string;
  msgId?: string;
  giftType?: number;
  repeatCount?: number;
  repeatEnd?: boolean;
}

export interface StreakResult {
  streakKey: string;
  isNewStreak: boolean;
  isActive: boolean;
  isFinal: boolean;
  delta: number;
  totalCount: number;
  isDuplicateClosing: boolean;
}

interface StreakEntry {
  lastRepeatCount: number;
  closed: boolean;
  closedAt: number;
  groupId: string;
  msgId: string;
  lastSeen: number;
}

export interface StreakTracker {
  readonly streaks: Map<string, StreakEntry>;
  process(input: StreakInput, now?: number): StreakResult;
  reset(): void;
}

export function createStreakTracker(): StreakTracker {
  const streaks = new Map<string, StreakEntry>();

  function evictStale(now: number): void {
    for (const [key, entry] of streaks.entries()) {
      if (now - entry.lastSeen >= STREAK_STALE_MS) {
        streaks.delete(key);
      }
    }
  }

  return {
    streaks,
    process(
      {
        userId = '',
        username = '',
        giftId = '',
        giftName = '',
        groupId = '',
        msgId = '',
        repeatCount = 1,
        repeatEnd = true
      }: StreakInput,
      now = Date.now()
    ): StreakResult {
      const count = Math.max(1, Number(repeatCount) || 1);
      evictStale(now);

      const actor = String(userId || username || 'anon');
      const giftKey = String(giftId || giftName || 'gift');
      const streakKey = `${actor}:${giftKey}`;
      const gid = String(groupId || '');
      const mid = String(msgId || '');
      const isFinal = Boolean(repeatEnd);

      const prev = streaks.get(streakKey);

      if (!prev) {
        streaks.set(streakKey, {
          lastRepeatCount: count,
          closed: isFinal,
          closedAt: isFinal ? now : 0,
          groupId: gid,
          msgId: mid,
          lastSeen: now
        });
        return {
          streakKey,
          isNewStreak: true,
          isActive: !isFinal,
          isFinal,
          delta: count,
          totalCount: count,
          isDuplicateClosing: false
        };
      }

      if (prev.closed) {
        const hasDistinctGroupId = Boolean(gid && prev.groupId && gid !== prev.groupId);
        const hasDistinctMsgId = Boolean(mid && prev.msgId && mid !== prev.msgId);
        const withinClosingWindow = now - prev.closedAt < CLOSING_WINDOW_MS;
        const isDuplicateClosing =
          isFinal &&
          !hasDistinctGroupId &&
          !hasDistinctMsgId &&
          withinClosingWindow &&
          count === prev.lastRepeatCount;

        if (isDuplicateClosing) {
          prev.lastSeen = now;
          return {
            streakKey,
            isNewStreak: false,
            isActive: false,
            isFinal: true,
            delta: 0,
            totalCount: count,
            isDuplicateClosing: true
          };
        }

        streaks.set(streakKey, {
          lastRepeatCount: count,
          closed: isFinal,
          closedAt: isFinal ? now : 0,
          groupId: gid,
          msgId: mid,
          lastSeen: now
        });
        return {
          streakKey,
          isNewStreak: true,
          isActive: !isFinal,
          isFinal,
          delta: count,
          totalCount: count,
          isDuplicateClosing: false
        };
      }

      // Active streak in progress
      const prevCount = prev.lastRepeatCount;
      const delta = Math.max(0, count - prevCount);
      prev.lastRepeatCount = Math.max(prevCount, count);
      prev.closed = isFinal;
      prev.closedAt = isFinal ? now : 0;
      if (gid) prev.groupId = gid;
      if (mid) prev.msgId = mid;
      prev.lastSeen = now;

      return {
        streakKey,
        isNewStreak: false,
        isActive: !isFinal,
        isFinal,
        delta,
        totalCount: count,
        isDuplicateClosing: false
      };
    },
    reset(): void {
      streaks.clear();
    }
  };
}

// --- TikTok event normalization ---

type AnyRecord = Record<string, unknown>;

function asRecord(value: unknown): AnyRecord {
  return value && typeof value === 'object' ? (value as AnyRecord) : {};
}

function firstUrl(image: unknown): string {
  if (!image || typeof image !== 'object') return '';
  const img = image as AnyRecord;
  if (Array.isArray(img.urlList)) return String(img.urlList.find(Boolean) || '');
  if (Array.isArray(img.urls)) return String(img.urls.find(Boolean) || '');
  if (Array.isArray(img.url)) return String(img.url.find(Boolean) || '');
  if (typeof img.url === 'string') return img.url;
  if (typeof img.uri === 'string' && img.uri.startsWith('http')) return img.uri;
  return '';
}

function parseBadgeNumber(badge: unknown): number {
  if (!badge || typeof badge !== 'object') return 0;
  const b = badge as AnyRecord;
  const logExtra = asRecord(b.logExtra);
  const fromLog = Number(logExtra.level || 0);
  if (Number.isFinite(fromLog) && fromLog > 0) return fromLog;
  const combineBadge = asRecord(b.combineBadge);
  const stringBadge = asRecord(b.stringBadge);
  const textBadge = asRecord(b.textBadge);
  const strVal = String(
    combineBadge.strValue || stringBadge.strValue || textBadge.defaultPattern || ''
  );
  const match = strVal.match(/\d+/);
  return match ? Number(match[0]) : 0;
}

export interface UserInfo {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  isModerator: boolean;
  isSubscriber: boolean;
  isSuperFan: boolean;
  isFollower: boolean;
  isFriend: boolean;
  isGifter: boolean;
  gifterLevel: number;
  memberLevel: number;
  topViewerRank: number;
}

export function userInfo(user: unknown, data: unknown = {}): UserInfo {
  const profile = asRecord(user);
  const d = asRecord(data);
  const identity = asRecord(d.userIdentity || profile.userIdentity);
  const msgFilter = asRecord(d.msgFilter);
  const attr = asRecord(profile.userAttr);
  const badges = Array.isArray(profile.badgeList) ? profile.badgeList : [];

  let badgeAdmin = false;
  let badgeSubscriber = false;
  let badgeTopRank = 0;
  let badgeGifterLevel = 0;
  let badgeMemberLevel = 0;

  for (const badge of badges) {
    if (!badge || typeof badge !== 'object') continue;
    const scene = Number((badge as AnyRecord).badgeScene || 0);
    if (scene === 1) badgeAdmin = true;
    else if (scene === 4) badgeSubscriber = true;
    else if (scene === 6) badgeTopRank = Math.max(badgeTopRank, parseBadgeNumber(badge));
    else if (scene === 8) badgeGifterLevel = Math.max(badgeGifterLevel, parseBadgeNumber(badge));
    else if (scene === 10) badgeMemberLevel = Math.max(badgeMemberLevel, parseBadgeNumber(badge));
  }

  const followInfo = asRecord(profile.followInfo);
  const payGrade = asRecord(profile.payGrade);
  const userHonor = asRecord(profile.userHonor);
  const fansClub = asRecord(profile.fansClub);
  const fansClubData = asRecord(fansClub.data);
  const fansClubInfo = asRecord(profile.fansClubInfo);
  const subscribeInfo = asRecord(profile.subscribeInfo);

  const followStatus = Number(
    followInfo.followStatus ?? profile.followStatus ?? profile.followRole ?? 0
  );
  const gifterLevel = Math.max(
    0,
    Number(
      profile.gifterLevel ?? payGrade.level ?? userHonor.level ?? badgeGifterLevel ?? 0
    )
  );
  const memberLevel = Math.max(
    0,
    Number(
      profile.memberLevel ?? fansClubData.level ?? fansClubInfo.fansLevel ?? badgeMemberLevel ?? 0
    )
  );
  const isModerator = Boolean(
    profile.isModerator ||
      identity.isModeratorOfAnchor ||
      identity.isAnchor ||
      attr.isAdmin ||
      attr.isSuperAdmin ||
      d.isSetToAdmin ||
      badgeAdmin
  );
  const isSubscriber = Boolean(
    profile.isSubscriber ||
      identity.isSubscriberOfAnchor ||
      msgFilter.isSubscribedToAnchor ||
      profile.isSubscribe ||
      subscribeInfo.isSubscribe ||
      badgeSubscriber
  );
  const isSuperFan = Boolean(
    profile.isSuperFan ||
      isSubscriber ||
      memberLevel > 0 ||
      Number(fansClubData.userFansClubStatus || 0) === 1
  );
  const isFriend = Boolean(
    profile.isFriend || identity.isMutualFollowingWithAnchor || followStatus === 2
  );
  const isFollower = Boolean(
    profile.isFollower || isFriend || identity.isFollowerOfAnchor || followStatus >= 1
  );
  const isGifter = Boolean(
    profile.isGifter || identity.isGiftGiverOfAnchor || msgFilter.isGifter || gifterLevel > 0
  );
  const topViewerRank = Math.max(
    0,
    Number(profile.topViewerRank ?? profile.topVipNo ?? d.topUserNo ?? badgeTopRank ?? 0)
  );

  return {
    userId: String(profile.userId || profile.idStr || profile.id || profile.uniqueId || ''),
    username: String(profile.uniqueId || ''),
    displayName: String(profile.nickname || profile.uniqueId || 'Alguien'),
    avatarUrl:
      firstUrl(profile.avatarThumb) ||
      firstUrl(profile.profilePictureMedium) ||
      firstUrl(profile.profilePicture) ||
      firstUrl(profile.avatarMedium) ||
      firstUrl(profile.avatarLarge),
    isModerator,
    isSubscriber,
    isSuperFan,
    isFollower,
    isFriend,
    isGifter,
    gifterLevel,
    memberLevel,
    topViewerRank
  };
}

export function normalizeTikTokEvent(
  type: string,
  data: unknown,
  now = Date.now(),
  locale: AppLocale = 'es'
): NormalizedEvent | null {
  const d = asRecord(data);

  if (type === 'imDelete') {
    const rawMsgIds = d.deleteMsgIdsList || d.deleteMsgIds || [];
    const rawUserIds = d.deleteUserIdsList || d.deleteUserIds || [];
    return {
      type: 'imDelete',
      timestamp: now,
      deleteMsgIds: Array.isArray(rawMsgIds) ? rawMsgIds.map((id) => String(id)).filter(Boolean) : [],
      deleteUserIds: Array.isArray(rawUserIds) ? rawUserIds.map((id) => String(id)).filter(Boolean) : []
    };
  }

  const mappedType =
    type === 'subNotify' || type === 'subscriptionNotify'
      ? 'subscribe'
      : type === 'barrage'
        ? 'chat'
        : type === 'member'
          ? 'join'
          : type;

  if (!EVENT_TYPES.includes(mappedType as EventType)) {
    return null;
  }
  const normalizedType = mappedType as EventType;

  const rawUser = asRecord(d.user || d.sender);
  const common = asRecord(d.common);
  const msgId = String(common.msgId ?? d.msgId ?? d.id ?? '');
  const rawCreateTime = Number(common.createTime ?? d.createTime ?? 0);
  const createTime =
    rawCreateTime > 0 && rawCreateTime < 1e12 ? rawCreateTime * 1000 : rawCreateTime;

  const base = {
    type: normalizedType,
    timestamp: now,
    msgId,
    ...(createTime > 0 ? { createTime } : {}),
    ...userInfo(rawUser, d)
  };

  if (normalizedType === 'gift') {
    const gift = asRecord(d.gift || d.giftDetails);
    const giftType = Number(gift.type ?? gift.giftType ?? d.giftType ?? 0);
    const isCombo =
      giftType === 1 ||
      Boolean(gift.combo) ||
      Number(d.comboCount || 0) > 1 ||
      Number(d.repeatCount || 0) > 1 ||
      Boolean(d.groupId);
    const repeatEndRaw = d.repeatEnd !== undefined ? d.repeatEnd : isCombo ? 0 : 1;
    const repeatEnd =
      typeof repeatEndRaw === 'boolean' ? repeatEndRaw : Number(repeatEndRaw) !== 0;

    const rawGiftName = String(gift.name || gift.giftName || d.giftName || '').trim();
    // Solo marcar como test si viene explícitamente en el payload (nunca por regex sobre el nombre del regalo)
    const isTest = Boolean(d.test || d.isTest);

    const giftId = String(d.giftId || gift.id || '');
    let catalogGift = giftId && giftId !== '0' ? findGiftById(giftId) : null;
    if (!catalogGift && isTest) {
      catalogGift = findGiftByName(rawGiftName);
    }
    const resolvedGiftId = giftId && giftId !== '0' ? giftId : catalogGift?.id || '';

    const normRaw = normalizeGiftText(rawGiftName);
    let displayGiftName = rawGiftName || catalogGift?.name || t(locale, 'common.giftCap');
    if (!isTest && catalogGift) {
      if (locale === 'en') {
        if (
          !rawGiftName ||
          normRaw === normalizeGiftText(catalogGift.name) ||
          normRaw === normalizeGiftText(catalogGift.nameEn)
        ) {
          displayGiftName = String(catalogGift.nameEn || catalogGift.name).replace(/\s*\(\d+\)\s*$/, '');
        }
      } else if (locale === 'pt') {
        const ptName = catalogGift.namePt || getDefaultGiftPtName(catalogGift.id);
        if (
          ptName &&
          (!rawGiftName ||
            normRaw === normalizeGiftText(catalogGift.name) ||
            normRaw === normalizeGiftText(catalogGift.nameEn))
        ) {
          displayGiftName = String(ptName).replace(/\s*\(\d+\)\s*$/, '');
        }
      } else {
        const shouldTranslateToEs =
          !rawGiftName || normRaw === normalizeGiftText(catalogGift.nameEn);
        if (shouldTranslateToEs) {
          displayGiftName = String(catalogGift.name).replace(/\s*\(\d+\)\s*$/, '');
        }
      }
    }

    const repeatCount = Math.max(1, Number(d.repeatCount || d.comboCount || 1));
    const rawCoins = Number(gift.diamondCount ?? d.diamondCount ?? 0);
    const coinsPerGift = Math.max(0, rawCoins > 0 ? rawCoins : Number(catalogGift?.coins || 0));
    const groupId = String(d.groupId ?? '');

    return {
      ...base,
      groupId,
      giftId: resolvedGiftId,
      giftName: displayGiftName,
      giftNameRaw: rawGiftName || displayGiftName,
      giftImageUrl:
        firstUrl(gift.image) ||
        firstUrl(gift.giftImage) ||
        firstUrl(gift.icon) ||
        firstUrl(gift.previewImage) ||
        catalogGift?.imageUrl ||
        '',
      giftType,
      coins: coinsPerGift * repeatCount,
      coinsPerGift,
      repeatCount,
      repeatEnd,
      test: isTest
    };
  }

  if (normalizedType === 'chat') {
    const displayText = asRecord(common.displayText);
    const text = String(
      d.comment || d.content || d.text || d.message || displayText.defaultPattern || ''
    ).trim();
    const publicArea = asRecord(d.publicAreaMessageCommon);
    const isHighlighted = Boolean(
      type === 'barrage' ||
        d.isHighlighted ||
        d.barrage ||
        publicArea.isAnchorMarked ||
        rawUser.isAnchorMarked ||
        (Array.isArray(d.commentTag) && d.commentTag.length > 0) ||
        d.backgroundImageV2 ||
        d.background
    );
    return {
      ...base,
      comment: text,
      message: text,
      isHighlighted,
      repeatCount: 1,
      coins: 0
    };
  }

  if (normalizedType === 'like') {
    return {
      ...base,
      repeatCount: Math.max(1, Number(d.count || d.likeCount || 1)),
      coins: 0,
      message: ''
    };
  }

  if (normalizedType === 'subscribe') {
    const subMonth = Math.max(1, Number(d.subMonth || 1));
    return {
      ...base,
      isSubscriber: true,
      isSuperFan: true,
      subMonth,
      repeatCount: 1,
      coins: 0,
      message: String(d.message || '')
    };
  }

  return {
    ...base,
    repeatCount: 1,
    coins: 0
  };
}

export function makeTestEvent(
  input: TestEventInput = {},
  locale: AppLocale = 'es'
): StreamEvent {
  const type: EventType =
    input.type && EVENT_TYPES.includes(input.type) ? input.type : 'gift';

  const roleFields = {
    isModerator: Boolean(input.isModerator),
    isSubscriber: Boolean(input.isSubscriber || type === 'subscribe'),
    isSuperFan: Boolean(input.isSuperFan || input.isSubscriber || type === 'subscribe'),
    isFollower: Boolean(input.isFollower),
    isFriend: Boolean(input.isFriend),
    isGifter: Boolean(input.isGifter || type === 'gift'),
    gifterLevel: Math.max(0, Number(input.gifterLevel || 0)),
    memberLevel: Math.max(0, Number(input.memberLevel || 0)),
    topViewerRank: Math.max(0, Number(input.topViewerRank || 0)),
    isHighlighted: Boolean(input.isHighlighted)
  };

  if (type === 'chat') {
    const message = String(input.message || input.comment || t(locale, 'sounds.testChatSample'));
    return {
      type: 'chat',
      msgId: String(input.msgId || `test_msg_${Date.now()}`),
      userId: String(input.userId || 'test_user'),
      username: String(input.username || 'tiktato_test'),
      displayName: String(input.displayName || t(locale, 'overlay.previewUser')),
      avatarUrl: '',
      comment: message,
      message,
      repeatCount: 1,
      coins: 0,
      test: true,
      timestamp: Date.now(),
      ...roleFields
    };
  }

  const repeatCount = Math.max(1, Number(input.repeatCount || 1));
  const rawInputName = type === 'gift' ? String(input.giftName || '').trim() : '';
  const catalogGift =
    type === 'gift'
      ? (input.giftId ? findGiftById(input.giftId) : null) ||
        (rawInputName ? findGiftByName(rawInputName) : null) ||
        findGiftById('5655')
      : null;
  const localizedCatalogName = catalogGift
    ? locale === 'en'
      ? catalogGift.nameEn || t('en', 'ov.jar.sampleRose')
      : locale === 'pt'
        ? catalogGift.namePt || getDefaultGiftPtName(catalogGift.id) || t('pt', 'ov.jar.sampleRose')
        : catalogGift.name || 'Rosa'
    : t(locale, 'ov.jar.sampleRose');
  const giftNameInput = type === 'gift' ? rawInputName || localizedCatalogName : '';
  const coinsPerGift = Math.max(0, Number(input.coins ?? catalogGift?.coins ?? 1));

  return {
    type,
    msgId: String(input.msgId || `test_msg_${Date.now()}`),
    userId: String(input.userId || 'test_user'),
    username: String(input.username || 'tiktato_test'),
    displayName: String(input.displayName || t(locale, 'overlay.previewUser')),
    avatarUrl: '',
    giftId: type === 'gift' ? String(input.giftId || catalogGift?.id || '') : '',
    giftName: type === 'gift' ? giftNameInput : '',
    giftImageUrl:
      type === 'gift' ? String(input.giftImageUrl || catalogGift?.imageUrl || '') : '',
    coins: type === 'gift' ? coinsPerGift * repeatCount : 0,
    coinsPerGift: type === 'gift' ? coinsPerGift : 0,
    repeatCount,
    streakDelta: repeatCount,
    suppressAlert: false,
    repeatEnd: true,
    test: true,
    message: String(input.message || ''),
    timestamp: Date.now(),
    ...roleFields
  };
}

// --- Alert matching, cooldowns, and alert building ---

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function giftMatches(
  pattern: unknown,
  giftName: unknown,
  options: { eventGiftId?: string; giftNameRaw?: string } = {}
): boolean {
  const normalizedPattern = normalizeGiftText(pattern);
  if (!normalizedPattern) return true;

  const eventCandidates = new Set<string>([
    ...getEquivalentGiftNames(typeof giftName === 'string' ? giftName : String(giftName ?? '')),
    ...getEquivalentGiftNames(options.giftNameRaw)
  ]);

  if (options.eventGiftId) {
    const catalogGift = findGiftById(options.eventGiftId);
    if (catalogGift) {
      getEquivalentGiftNames(catalogGift).forEach((name) => eventCandidates.add(name));
    }
  }

  if (eventCandidates.size === 0) return false;

  if (normalizedPattern.includes('*')) {
    const regex = new RegExp(
      `^${normalizedPattern.split('*').map(escapeRegExp).join('.*')}$`,
      'i'
    );
    for (const candidate of eventCandidates) {
      if (regex.test(candidate)) return true;
    }
    return false;
  }

  const patternCandidates = new Set<string>([
    normalizedPattern,
    stripCoinSuffix(normalizedPattern),
    ...getEquivalentGiftNames(typeof pattern === 'string' ? pattern : String(pattern ?? ''))
  ]);

  for (const candidate of eventCandidates) {
    if (patternCandidates.has(candidate)) return true;
  }
  return false;
}

interface ActiveComboEntry {
  groupId: string;
  lastRepeatCount: number;
  lastSeen: number;
}

const activeCombosByCooldowns = new WeakMap<Map<string, number>, Map<string, ActiveComboEntry>>();

function getActiveCombos(cooldowns: Map<string, number>): Map<string, ActiveComboEntry> {
  let map = activeCombosByCooldowns.get(cooldowns);
  if (!map) {
    map = new Map<string, ActiveComboEntry>();
    activeCombosByCooldowns.set(cooldowns, map);
  }
  return map;
}

function cooldownKey(rule: Pick<AlertRule, 'id'>, event: Partial<StreamEvent>): string {
  return `${rule.id}:${event.userId || event.username || 'anon'}`;
}

function isRuleEligible(
  rule: AlertRule,
  event: Partial<StreamEvent>,
  cooldowns: Map<string, number>,
  now: number
): boolean {
  if (!rule || rule.enabled === false) return false;
  if (rule.eventType !== event.type) return false;

  if (event.type === 'gift') {
    if (Number(event.coins || 0) < Number(rule.minCoins || 0)) return false;
    const ruleGiftId = String(rule.giftId || '').trim();
    const eventGiftId = String(event.giftId || '').trim();

    if (ruleGiftId && eventGiftId) {
      if (ruleGiftId !== eventGiftId) {
        if (
          !rule.giftName ||
          !giftMatches(rule.giftName, event.giftName, {
            eventGiftId,
            giftNameRaw: event.giftNameRaw
          })
        ) {
          return false;
        }
      }
    } else if (
      !giftMatches(rule.giftName, event.giftName, {
        eventGiftId,
        giftNameRaw: event.giftNameRaw
      })
    ) {
      return false;
    }
  }

  if (event.test) return true;

  const key = cooldownKey(rule, event);
  if (event.type === 'gift' && event.repeatEnd === false) {
    const active = getActiveCombos(cooldowns).get(key);
    if (active && now - active.lastSeen < ACTIVE_COMBO_STALE_MS) {
      const eventGroupId = String(event.groupId || '');
      const sameGroup = !eventGroupId || !active.groupId || eventGroupId === active.groupId;
      const count = Math.max(1, Number(event.repeatCount) || 1);
      if (sameGroup && count >= active.lastRepeatCount) {
        return true;
      }
    }
  }

  const cooldownMs = Math.max(0, Number(rule.cooldownSeconds) || 0) * 1000;
  if (cooldownMs <= 0) return true;
  const lastPlayed = cooldowns.get(key);
  if (lastPlayed === undefined) return true;
  return now - lastPlayed >= cooldownMs;
}

function specificity(rule: AlertRule, event: Partial<StreamEvent>): number {
  let giftBonus = 0;
  if (rule.eventType === 'gift') {
    const ruleGiftId = String(rule.giftId || '').trim();
    const eventGiftId = String(event?.giftId || '').trim();
    if (ruleGiftId && eventGiftId && ruleGiftId === eventGiftId) {
      giftBonus = 2_000_000;
    } else if (ruleGiftId || rule.giftName) {
      giftBonus = 1_000_000;
    }
  }
  return giftBonus + Number(rule.minCoins || 0) * 100;
}

export function selectRule(
  rules: readonly AlertRule[] | null | undefined,
  event: Partial<StreamEvent>,
  cooldowns: Map<string, number> = new Map(),
  now = Date.now()
): AlertRule | null {
  const eligible = (Array.isArray(rules) ? rules : [])
    .filter((rule) => isRuleEligible(rule, event, cooldowns, now))
    .sort((left, right) => {
      const bySpecificity = specificity(right, event) - specificity(left, event);
      if (bySpecificity !== 0) return bySpecificity;
      return Number(left.order || 0) - Number(right.order || 0);
    });
  return eligible[0] ?? null;
}

function setCooldownBounded(
  cooldowns: Map<string, number>,
  key: string,
  now: number,
  limit: number
): void {
  if (cooldowns.has(key)) {
    cooldowns.delete(key);
  }
  cooldowns.set(key, now);
  while (cooldowns.size > limit) {
    const oldestKey = cooldowns.keys().next().value;
    if (oldestKey === undefined) break;
    cooldowns.delete(oldestKey);
  }
}

export function markPlayed(
  rule: Pick<AlertRule, 'id'>,
  event: Partial<StreamEvent>,
  cooldowns: Map<string, number> = new Map(),
  now = Date.now(),
  maxEntries = MAX_COOLDOWN_ENTRIES
): Map<string, number> {
  const key = cooldownKey(rule, event);
  const activeCombos = getActiveCombos(cooldowns);
  const limit = Math.max(1, Number(maxEntries) || MAX_COOLDOWN_ENTRIES);

  if (event.type === 'gift' && event.repeatEnd === false) {
    if (activeCombos.has(key)) {
      activeCombos.delete(key);
    }
    activeCombos.set(key, {
      groupId: String(event.groupId || ''),
      lastRepeatCount: Math.max(1, Number(event.repeatCount) || 1),
      lastSeen: now
    });
    while (activeCombos.size > limit) {
      const oldestKey = activeCombos.keys().next().value;
      if (oldestKey === undefined) break;
      activeCombos.delete(oldestKey);
    }
    return cooldowns;
  }

  activeCombos.delete(key);
  setCooldownBounded(cooldowns, key, now, limit);
  return cooldowns;
}

function finalizeActiveCombo(
  rule: Pick<AlertRule, 'id'>,
  event: Partial<StreamEvent>,
  cooldowns: Map<string, number>,
  now: number,
  maxEntries = MAX_COOLDOWN_ENTRIES
): void {
  const key = cooldownKey(rule, event);
  const activeCombos = getActiveCombos(cooldowns);
  if (!activeCombos.has(key)) return;
  activeCombos.delete(key);
  setCooldownBounded(cooldowns, key, now, Math.max(1, Number(maxEntries) || MAX_COOLDOWN_ENTRIES));
}

export interface BuildAlertOptions {
  sound?: PlayableSound | null;
  now?: number;
  test?: boolean;
  playEveryStreak?: boolean;
}

export function buildAlert(
  event: Partial<StreamEvent> & { type: EventType },
  rule: AlertRule,
  { sound = null, now = Date.now(), test = false, playEveryStreak = false }: BuildAlertOptions = {}
): AlertPayload | null {
  if (Boolean(event.suppressAlert) || (event.type === 'gift' && Number(event.streakDelta) === 0)) {
    return null;
  }

  const repeat =
    event.type === 'gift' && playEveryStreak ? Math.max(1, Number(event.streakDelta || 1)) : 1;

  return {
    id: `alert_${now}_${Math.random().toString(36).slice(2, 8)}`,
    type: event.type,
    username: event.username || 'alguien',
    displayName: event.displayName || event.username || 'Alguien',
    avatarUrl: event.avatarUrl || '',
    giftId: event.giftId || rule.giftId || '',
    giftName: event.giftName || '',
    giftImageUrl: event.giftImageUrl || rule.giftImageUrl || '',
    coins: Number(event.coins || 0),
    repeatCount: Number(event.repeatCount || 1),
    streakDelta: Number(event.streakDelta ?? event.repeatCount ?? 1),
    message: event.message || '',
    ...(event.comment ? { comment: event.comment } : {}),
    createdAt: new Date(now).toISOString(),
    test: Boolean(test || event.test),
    ruleId: rule.id,
    sound: sound
      ? {
          id: sound.id || rule.soundId,
          name: sound.name || rule.soundId,
          kind: sound.kind || (String(rule.soundId).startsWith('builtin:') ? 'builtin' : 'file'),
          key: sound.key || String(rule.soundId).replace('builtin:', ''),
          url: sound.url || '',
          volume: Number(rule.volume ?? 1),
          repeat
        }
      : null
  };
}

// --- Single unified EventPipeline ---

export interface EventPipelineOptions {
  resolveSound: (soundId: string) => PlayableSound | null;
  cooldowns?: Map<string, number>;
  streakTracker?: StreakTracker;
}

export interface ProcessEventConfig {
  rules: readonly AlertRule[];
  soundsPlayEveryStreak?: boolean;
  ttsPlayEveryStreak?: boolean;
  jarConfig?: Partial<JarConfig>;
}

export interface EventPipelineResult {
  streak: StreakResult | null;
  rule: AlertRule | null;
  alert: AlertPayload | null;
  jarDelta: number;
  jarCoinsAdded: number;
  jarIsNewStreak: boolean;
  ttsSuppress: boolean;
  ttsStreakDelta: number;
}

export interface EventPipeline {
  readonly streakTracker: StreakTracker;
  readonly cooldowns: Map<string, number>;
  process(event: StreamEvent, config: ProcessEventConfig, now?: number): EventPipelineResult;
  reset(): void;
  resetCooldowns(): void;
}

export function createEventPipeline({
  resolveSound,
  cooldowns = new Map<string, number>(),
  streakTracker = createStreakTracker()
}: EventPipelineOptions): EventPipeline {
  return {
    streakTracker,
    cooldowns,
    process(event: StreamEvent, config: ProcessEventConfig, now = Date.now()): EventPipelineResult {
      const rules = Array.isArray(config.rules) ? config.rules : [];

      if (event.type !== 'gift') {
        const rule = selectRule(rules, event, cooldowns, now);
        let alert: AlertPayload | null = null;
        if (rule) {
          if (!event.test) {
            markPlayed(rule, event, cooldowns, now);
          }
          const sound = resolveSound(rule.soundId);
          alert = buildAlert(event, rule, {
            sound,
            now,
            test: Boolean(event.test),
            playEveryStreak: false
          });
        }
        return {
          streak: null,
          rule,
          alert,
          jarDelta: 0,
          jarCoinsAdded: 0,
          jarIsNewStreak: false,
          ttsSuppress: false,
          ttsStreakDelta: 0
        };
      }

      // Gift event: run ONE streakTracker to derive Sounds, Jar, and TTS consistently
      const repeatCountTotal = Math.max(1, Number(event.repeatCount) || 1);
      const coinsPerGift = Math.max(
        0,
        Number(
          event.coinsPerGift ??
            (event.coins ? Math.round(Number(event.coins) / repeatCountTotal) : 0)
        ) || 0
      );

      const streak: StreakResult = event.test
        ? {
            streakKey: `${event.userId || event.username || 'anon'}:${event.giftId || event.giftName || 'gift'}`,
            isNewStreak: true,
            isActive: false,
            isFinal: true,
            delta: Math.max(0, Number(event.streakDelta ?? repeatCountTotal) || 0),
            totalCount: repeatCountTotal,
            isDuplicateClosing: false
          }
        : streakTracker.process(
            {
              userId: event.userId,
              username: event.username,
              giftId: event.giftId,
              giftName: event.giftName,
              groupId: event.groupId,
              msgId: event.msgId,
              giftType: event.giftType,
              repeatCount: repeatCountTotal,
              repeatEnd: event.repeatEnd !== false
            },
            now
          );

      // Sounds decision
      const soundsPlayEveryStreak = config.soundsPlayEveryStreak !== false;
      let soundDelta = 0;
      let soundSuppress = true;
      if (!streak.isDuplicateClosing) {
        if (soundsPlayEveryStreak) {
          soundDelta = streak.delta;
          soundSuppress = streak.delta <= 0;
        } else {
          soundDelta = streak.isFinal ? 1 : 0;
          soundSuppress = !streak.isFinal;
        }
      }

      // Jar decision
      const passesJar = config.jarConfig ? shouldPassJarFilter(config.jarConfig, event) : true;
      const jarDelta = passesJar && !streak.isDuplicateClosing ? streak.delta : 0;
      const jarCoinsAdded = jarDelta > 0 ? Math.max(0, coinsPerGift * jarDelta) : 0;
      const jarIsNewStreak = jarDelta > 0 ? streak.isNewStreak : false;

      // TTS decision
      const ttsPlayEveryStreak = config.ttsPlayEveryStreak === true;
      let ttsStreakDelta = 0;
      let ttsSuppress = true;
      if (!streak.isDuplicateClosing) {
        if (ttsPlayEveryStreak) {
          ttsStreakDelta = streak.delta;
          ttsSuppress = streak.delta <= 0;
        } else {
          ttsStreakDelta = streak.isFinal ? 1 : 0;
          ttsSuppress = !streak.isFinal;
        }
      }

      // Rule selection & alert building
      const rule = selectRule(rules, event, cooldowns, now);
      let alert: AlertPayload | null = null;
      if (rule && !soundSuppress) {
        const soundEvent: StreamEvent = {
          ...event,
          streakDelta: soundDelta,
          suppressAlert: false
        };
        if (!event.test) {
          markPlayed(rule, soundEvent, cooldowns, now);
        }
        const sound = resolveSound(rule.soundId);
        alert = buildAlert(soundEvent, rule, {
          sound,
          now,
          test: Boolean(event.test),
          playEveryStreak: soundsPlayEveryStreak
        });
      } else if (rule && soundSuppress && streak.isFinal && !event.test) {
        finalizeActiveCombo(rule, event, cooldowns, now);
      }

      return {
        streak,
        rule,
        alert,
        jarDelta,
        jarCoinsAdded,
        jarIsNewStreak,
        ttsSuppress,
        ttsStreakDelta
      };
    },
    reset(): void {
      streakTracker.reset();
    },
    resetCooldowns(): void {
      cooldowns.clear();
      getActiveCombos(cooldowns).clear();
    }
  };
}
