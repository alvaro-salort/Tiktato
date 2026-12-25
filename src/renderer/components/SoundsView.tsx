import type { TargetedSubmitEvent } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { getLocalizedBuiltinSounds, type AppLocale } from '../../shared/i18n';
import type {
  ActivityItem,
  AlertRule,
  AppState,
  EventType,
  GiftCatalogItem,
  SoundFile
} from '../../shared/types';
import { normalizeGiftText, stripCoinSuffix } from '../../shared/utils';
import {
  cleanGiftDisplayName,
  defaultSoundForNewGiftRule,
  findCatalogGift,
  findGeneralRule,
  findRuleForCatalogGift,
  getEventLabels,
  getExtraGeneralRules,
  getFeaturedGiftsWithConfigured,
  getQuickRules,
  getSoundDisplayName,
  getSpecificGiftRules,
  safeRendererImageUrl
} from '../lib/helpers';
import { useI18n } from '../lib/i18n-context';
import { Icon, type IconName } from './Icons';

export interface ConfirmPrompt {
  title: string;
  message: string;
  acceptLabel?: string;
  destructive?: boolean;
}

export interface SoundsViewProps {
  state: AppState;
  onSaveRules: (rules: AlertRule[], toastMessage?: string) => Promise<boolean>;
  onImportSound: () => Promise<SoundFile | null>;
  onPreviewSound: (soundId: string, volume?: number) => Promise<void>;
  onRefreshGifts: () => Promise<void>;
  onOpenSoundsLibrary: () => void;
  onOpenAudioSettings: () => void;
  onTestEvent: (type: EventType) => Promise<void>;
  onConfirm: (prompt: ConfirmPrompt) => Promise<boolean>;
  onShowToast: (message: string, kind?: 'info' | 'error') => void;
}

interface RuleDraft {
  editingId: string | null;
  eventType: EventType;
  giftId: string;
  giftName: string;
  giftImageUrl: string;
  manualGiftMode: boolean;
  minCoins: number;
  soundId: string;
  volumePercent: number;
  cooldownSeconds: number;
  enabled: boolean;
}

const EVENT_ICON_MAP: Record<EventType, IconName> = {
  gift: 'gift',
  follow: 'follow',
  share: 'share',
  like: 'like',
  chat: 'chat',
  subscribe: 'follow',
  join: 'follow'
};

function createEmptyDraft(sounds: readonly SoundFile[]): RuleDraft {
  return {
    editingId: null,
    eventType: 'gift',
    giftId: '',
    giftName: '',
    giftImageUrl: '',
    manualGiftMode: false,
    minCoins: 0,
    soundId: defaultSoundForNewGiftRule(sounds),
    volumePercent: 100,
    cooldownSeconds: 0,
    enabled: true
  };
}

function SoundSelectOptions({
  customSounds,
  locale
}: {
  customSounds: readonly SoundFile[];
  locale: AppLocale;
}) {
  const { t } = useI18n();
  const builtins = getLocalizedBuiltinSounds(locale);
  return (
    <>
      {customSounds.length > 0 && (
        <optgroup label={t('sounds.yourSoundsGroup')}>
          {customSounds.map((sound) => (
            <option key={sound.id} value={sound.id}>
              {sound.name}
            </option>
          ))}
        </optgroup>
      )}
      <optgroup label={t('sounds.builtinSoundsGroup')}>
        {builtins.map((sound) => (
          <option key={sound.id} value={sound.id}>
            {sound.name}
          </option>
        ))}
      </optgroup>
      <option value="__import__">{t('sounds.uploadOption')}</option>
    </>
  );
}

function ActivityDetail({ item }: { item: ActivityItem }) {
  const { t, formatNum } = useI18n();
  if (item.type === 'gift') {
    return (
      <>
        {t('sounds.activity.sentGift')}{' '}
        <strong>{item.giftName || t('common.aGift')}</strong>
        {item.repeatCount > 1 ? ` ×${formatNum(item.repeatCount)}` : ''}
      </>
    );
  }
  if (item.type === 'follow') return <>{t('sounds.activity.followed')}</>;
  if (item.type === 'share') return <>{t('sounds.activity.shared')}</>;
  if (item.type === 'subscribe') return <>{t('sounds.activity.subscribed')}</>;
  if (item.type === 'join') return <>{t('sounds.activity.joined')}</>;
  if (item.type === 'chat') return <em>{item.comment || ''}</em>;
  return <>{t('sounds.activity.likes', { count: formatNum(item.repeatCount) })}</>;
}

function shouldIgnoreRowClick(target: EventTarget | null): boolean {
  const selection = typeof window !== 'undefined' ? window.getSelection()?.toString() : '';
  if (selection) return true;
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest('button, select, input, label, a, [data-stop="true"]'));
}

export function SoundsView({
  state,
  onSaveRules,
  onImportSound,
  onPreviewSound,
  onRefreshGifts,
  onOpenSoundsLibrary,
  onOpenAudioSettings,
  onTestEvent,
  onConfirm,
  onShowToast
}: SoundsViewProps) {
  const { locale, t, formatNum } = useI18n();
  const eventLabels = useMemo(() => getEventLabels(locale), [locale]);
  const quickRules = useMemo(() => getQuickRules(locale), [locale]);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editorAdvancedOpen, setEditorAdvancedOpen] = useState(false);
  const [draft, setDraft] = useState<RuleDraft>(() => createEmptyDraft(state.sounds));
  const [giftSearch, setGiftSearch] = useState('');
  const [refreshingGifts, setRefreshingGifts] = useState(false);
  const [testBarOpen, setTestBarOpen] = useState(false);

  const editorRef = useRef<HTMLDivElement>(null);
  const giftSearchRef = useRef<HTMLInputElement>(null);

  const gifts = state.gifts || [];
  const rules = state.rules || [];
  const customSounds = state.sounds || [];

  const featuredGifts = useMemo(
    () => getFeaturedGiftsWithConfigured(gifts, rules),
    [gifts, rules]
  );
  const specificGiftRules = useMemo(() => getSpecificGiftRules(rules), [rules]);
  const extraGeneralRules = useMemo(() => getExtraGeneralRules(rules), [rules]);

  const filteredCatalog = useMemo(() => {
    const query = normalizeGiftText(giftSearch);
    const list = query
      ? gifts.filter(
          (gift) =>
            normalizeGiftText(gift.name).includes(query) ||
            normalizeGiftText(gift.nameEn).includes(query) ||
            normalizeGiftText(gift.namePt || '').includes(query) ||
            String(gift.coins).includes(query)
        )
      : gifts;
    return list.slice(0, 60);
  }, [gifts, giftSearch]);

  useEffect(() => {
    if (editorOpen && editorRef.current) {
      editorRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [editorOpen, draft.editingId]);

  const openEditorForRule = (rule: AlertRule | null, focusSearch = false) => {
    setGiftSearch('');
    if (!rule) {
      setDraft(createEmptyDraft(customSounds));
      setEditorAdvancedOpen(false);
      setEditorOpen(true);
      if (focusSearch) {
        window.setTimeout(() => giftSearchRef.current?.focus(), 40);
      }
      return;
    }

    let resolvedGiftId = rule.giftId || '';
    let resolvedImage = rule.giftImageUrl || '';
    if (
      !resolvedGiftId &&
      rule.giftName &&
      rule.eventType === 'gift' &&
      !rule.giftName.includes('*')
    ) {
      const match = findCatalogGift(gifts, { giftName: rule.giftName });
      if (match) {
        resolvedGiftId = match.id;
        if (!resolvedImage) resolvedImage = match.imageUrl || '';
      }
    }
    const isManual =
      rule.eventType === 'gift' &&
      Boolean(rule.giftName) &&
      (!resolvedGiftId || rule.giftName.includes('*'));

    setDraft({
      editingId: rule.id || null,
      eventType: rule.eventType || 'gift',
      giftId: resolvedGiftId,
      giftName: rule.giftName || '',
      giftImageUrl: resolvedImage,
      manualGiftMode: isManual,
      minCoins: Number(rule.minCoins ?? 0),
      soundId: rule.soundId || defaultSoundForNewGiftRule(customSounds),
      volumePercent: Math.round((rule.volume ?? 1) * 100),
      cooldownSeconds: Number(rule.cooldownSeconds ?? 0),
      enabled: rule.enabled !== false
    });
    setEditorAdvancedOpen(isManual || rule.eventType !== 'gift');
    setEditorOpen(true);
  };

  const openEditorForPresetGift = (gift: GiftCatalogItem) => {
    const existing = findRuleForCatalogGift(rules, gift);
    if (existing) {
      openEditorForRule(existing);
      return;
    }
    const cleanName = cleanGiftDisplayName(gift.name);
    setGiftSearch('');
    setDraft({
      editingId: null,
      eventType: 'gift',
      giftId: gift.id,
      giftName: cleanName,
      giftImageUrl: gift.imageUrl || '',
      manualGiftMode: false,
      minCoins: gift.coins || 0,
      soundId: defaultSoundForNewGiftRule(customSounds),
      volumePercent: 100,
      cooldownSeconds: 0,
      enabled: true
    });
    setEditorAdvancedOpen(false);
    setEditorOpen(true);
  };

  const selectCatalogGiftInDraft = (gift: GiftCatalogItem) => {
    const existing = findRuleForCatalogGift(rules, gift);
    if (existing && !draft.editingId) {
      openEditorForRule(existing);
      return;
    }
    setDraft((prev) => ({
      ...prev,
      eventType: 'gift',
      giftId: gift.id,
      giftName: cleanGiftDisplayName(gift.name),
      giftImageUrl: gift.imageUrl || '',
      manualGiftMode: false,
      minCoins: gift.coins || 0
    }));
  };

  const handleSpecificRuleSoundChange = async (rule: AlertRule, nextValue: string) => {
    let soundId = nextValue;
    if (soundId === '__import__') {
      const imported = await onImportSound();
      if (!imported) return;
      soundId = imported.id;
    }
    const updated = rules.map((item) => (item.id === rule.id ? { ...item, soundId } : item));
    await onSaveRules(
      updated,
      `${rule.giftName || t('common.giftCap')}: ${getSoundDisplayName(soundId, customSounds, locale)}`
    );
  };

  const handleSpecificRuleDelete = async (rule: AlertRule) => {
    const label = rule.giftName || eventLabels[rule.eventType];
    const ok = await onConfirm({
      title: t('sounds.confirm.deleteRuleTitle'),
      message: t('sounds.confirm.deleteRuleMessage', { label }),
      acceptLabel: t('sounds.confirm.deleteRuleAccept'),
      destructive: true
    });
    if (!ok) return;
    await onSaveRules(
      rules.filter((item) => item.id !== rule.id),
      t('sounds.toast.ruleDeleted', { label })
    );
  };

  const handleToggleRuleEnabled = async (rule: AlertRule, enabled: boolean, label: string) => {
    const updated = rules.map((item) => (item.id === rule.id ? { ...item, enabled } : item));
    await onSaveRules(
      updated,
      t(enabled ? 'sounds.toast.enabled' : 'sounds.toast.disabled', { label })
    );
  };

  const handleQuickRuleSoundChange = async (
    template: (typeof quickRules)[number],
    existing: AlertRule | null,
    nextValue: string
  ) => {
    let soundId = nextValue;
    if (soundId === '__import__') {
      const imported = await onImportSound();
      if (!imported) return;
      soundId = imported.id;
    }
    const nextRules = [...rules];
    if (existing) {
      const idx = nextRules.findIndex((r) => r.id === existing.id);
      if (idx >= 0) nextRules[idx] = { ...nextRules[idx], soundId };
    } else {
      nextRules.push({
        id: '',
        eventType: template.type,
        giftName: '',
        minCoins: template.type === 'gift' ? 1 : 0,
        soundId: soundId || template.soundId,
        volume: 1,
        cooldownSeconds: template.type === 'gift' ? 2 : 0,
        enabled: true,
        order: nextRules.length
      });
    }
    await onSaveRules(nextRules, t('sounds.toast.ruleSoundUpdated', { label: template.label }));
  };

  const handleQuickRuleToggle = async (
    template: (typeof quickRules)[number],
    existing: AlertRule | null,
    enabled: boolean
  ) => {
    const nextRules = [...rules];
    if (existing) {
      const idx = nextRules.findIndex((r) => r.id === existing.id);
      if (idx >= 0) nextRules[idx] = { ...nextRules[idx], enabled };
    } else {
      nextRules.push({
        id: '',
        eventType: template.type,
        giftName: '',
        minCoins: template.type === 'gift' ? 1 : 0,
        soundId: template.soundId,
        volume: 1,
        cooldownSeconds: template.type === 'gift' ? 2 : 0,
        enabled,
        order: nextRules.length
      });
    }
    await onSaveRules(
      nextRules,
      t(enabled ? 'sounds.toast.enabled' : 'sounds.toast.disabled', { label: template.label })
    );
  };

  const handleDraftSoundChange = async (nextValue: string) => {
    if (nextValue === '__import__') {
      const imported = await onImportSound();
      if (imported) {
        setDraft((prev) => ({ ...prev, soundId: imported.id }));
      }
      return;
    }
    setDraft((prev) => ({ ...prev, soundId: nextValue }));
  };

  const handleSaveDraft = async (e: TargetedSubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    const isGift = draft.eventType === 'gift';
    const trimmedName = isGift ? draft.giftName.trim() : '';
    const isWildcard = trimmedName.includes('*');
    const catalogMatch =
      isGift && !isWildcard
        ? findCatalogGift(gifts, { giftId: draft.giftId, giftName: trimmedName })
        : null;

    const nextRule: AlertRule = {
      id: draft.editingId || '',
      eventType: draft.eventType,
      giftId: isGift && !isWildcard ? draft.giftId || catalogMatch?.id || '' : '',
      giftName: trimmedName,
      giftImageUrl:
        isGift && !isWildcard
          ? safeRendererImageUrl(draft.giftImageUrl || catalogMatch?.imageUrl || '')
          : '',
      minCoins: isGift ? Math.max(0, Math.round(Number(draft.minCoins) || 0)) : 0,
      soundId: draft.soundId === '__import__' ? 'builtin:coin' : draft.soundId || 'builtin:coin',
      volume: Math.max(0, Math.min(1.5, (Number(draft.volumePercent) || 0) / 100)),
      cooldownSeconds: Math.max(0, Math.min(86400, Math.round(Number(draft.cooldownSeconds) || 0))),
      enabled: draft.enabled,
      order: rules.length
    };

    const nextRules = [...rules];
    const existingIdx = draft.editingId
      ? nextRules.findIndex((item) => item.id === draft.editingId)
      : -1;
    if (existingIdx >= 0) {
      nextRules[existingIdx] = {
        ...nextRules[existingIdx],
        ...nextRule,
        id: nextRules[existingIdx].id,
        order: nextRules[existingIdx].order ?? existingIdx
      };
    } else {
      nextRules.push(nextRule);
    }

    const saved = await onSaveRules(
      nextRules,
      existingIdx >= 0 ? t('sounds.toast.ruleUpdated') : t('sounds.toast.ruleAdded')
    );
    if (saved) {
      setEditorOpen(false);
    }
  };

  const handleRefreshCatalog = async () => {
    if (refreshingGifts) return;
    setRefreshingGifts(true);
    try {
      await onRefreshGifts();
    } finally {
      setRefreshingGifts(false);
    }
  };

  const editorMode = draft.manualGiftMode
    ? 'manual'
    : !draft.giftId && !draft.giftName
      ? 'any'
      : 'catalog';

  const editorAdvancedSummary = [
    eventLabels[draft.eventType] || draft.eventType,
    editorMode === 'any'
      ? t('sounds.summaryAnyGift')
      : editorMode === 'manual'
        ? t('sounds.summaryManual')
        : '',
    draft.eventType === 'gift'
      ? draft.minCoins > 0
        ? t('sounds.summaryMinCoins', {
            count: formatNum(draft.minCoins),
            unit: t(draft.minCoins === 1 ? 'common.coin' : 'common.coins')
          })
        : t('sounds.summaryNoMin')
      : '',
    draft.cooldownSeconds > 0
      ? t('sounds.summaryCooldown', { seconds: draft.cooldownSeconds })
      : t('sounds.summaryNoCooldown')
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div id="panel-sounds" class="tab-panel" role="tabpanel" aria-labelledby="tab-sounds">
      <div class="sounds-grid">
        <section>
          <div class="view-head">
            <div class="view-head-left">
              <h1 class="view-title">{t('sounds.title')}</h1>
            </div>
            <div class="view-actions">
              <button
                class="btn btn-ghost btn-sm"
                type="button"
                onClick={onOpenSoundsLibrary}
              >
                <Icon name="library" className="icon-sm" />
                {t('sounds.library')}
              </button>
              <button
                class="btn btn-ghost btn-sm"
                type="button"
                onClick={() => void onImportSound()}
              >
                <Icon name="upload" className="icon-sm" />
                {t('sounds.uploadAudio')}
              </button>
              <button
                class="icon-btn bordered"
                type="button"
                title={t('sounds.audioSettingsTitle')}
                aria-label={t('sounds.audioSettingsTitle')}
                onClick={onOpenAudioSettings}
              >
                <Icon name="settings" className="icon-sm" />
              </button>
              <button
                class="btn btn-primary btn-sm"
                type="button"
                onClick={() => openEditorForRule(null, true)}
              >
                <Icon name="plus" className="icon-sm" />
                {t('sounds.newRule')}
              </button>
            </div>
          </div>

          <div class="group-label first">
            <span>{t('sounds.featuredGifts')}</span>
          </div>
          <div class="gifts-grid" aria-label={t('sounds.featuredGifts')}>
            {featuredGifts.map((gift) => {
              const existing = findRuleForCatalogGift(rules, gift);
              const displayName = cleanGiftDisplayName(gift.name);
              const meta = existing
                ? getSoundDisplayName(existing.soundId, customSounds, locale)
                : `${formatNum(gift.coins)} ${t(gift.coins === 1 ? 'common.coin' : 'common.coins')}`;
              const imgUrl = safeRendererImageUrl(gift.imageUrl);
              return (
                <button
                  key={`${gift.id}:${displayName}`}
                  class={`gift-tile ${existing ? 'is-configured' : ''}`}
                  type="button"
                  title={existing ? `${displayName}: ${meta}` : displayName}
                  onClick={() => openEditorForPresetGift(gift)}
                >
                  <span class="gift-thumb">
                    {imgUrl ? (
                      <img src={imgUrl} alt={displayName} loading="lazy" />
                    ) : (
                      <Icon name="gift" />
                    )}
                    {existing && (
                      <span class="gift-thumb-check" aria-hidden="true">
                        <Icon name="check" />
                      </span>
                    )}
                  </span>
                  <span class="gift-tile-copy">
                    <strong>{displayName}</strong>
                    <small>{meta}</small>
                  </span>
                </button>
              );
            })}
          </div>

          {editorOpen && (
            <div ref={editorRef} class="editor-panel" aria-label={t('sounds.editorAria')}>
              <div class="editor-head">
                <h3>
                  {draft.editingId
                    ? t('sounds.editorTitleEdit', {
                        name: draft.giftName || eventLabels[draft.eventType]
                      })
                    : draft.giftName
                      ? t('sounds.editorTitleNew', { name: draft.giftName })
                      : t('sounds.newRule')}
                </h3>
                <button
                  class="icon-btn"
                  type="button"
                  aria-label={t('sounds.editorCloseAria')}
                  title={t('sounds.editorCloseAria')}
                  onClick={() => setEditorOpen(false)}
                >
                  <Icon name="close" />
                </button>
              </div>

              <form onSubmit={handleSaveDraft}>
                {draft.eventType === 'gift' && !draft.manualGiftMode && (
                  <>
                    <div class="editor-search-row">
                      <div class="search-field">
                        <Icon name="search" className="icon-sm" />
                        <input
                          ref={giftSearchRef}
                          type="search"
                          autocomplete="off"
                          placeholder={t('sounds.searchGiftPlaceholder')}
                          aria-label={t('sounds.searchGiftAria')}
                          value={giftSearch}
                          onInput={(e) => setGiftSearch(e.currentTarget.value)}
                        />
                      </div>
                      <button
                        class="icon-btn bordered"
                        type="button"
                        disabled={refreshingGifts}
                        onClick={() => void handleRefreshCatalog()}
                        title={t('sounds.refreshCatalogTitle')}
                        aria-label={t('sounds.refreshCatalogTitle')}
                      >
                        <Icon name="refresh" className="icon-sm" />
                      </button>
                    </div>

                    <div
                      class="catalog-mini-grid"
                      role="listbox"
                      aria-label={t('sounds.catalogAria')}
                    >
                      {filteredCatalog.length === 0 ? (
                        <div class="catalog-empty">{t('sounds.catalogEmpty')}</div>
                      ) : (
                        filteredCatalog.map((gift) => {
                          const isSelected =
                            (Boolean(draft.giftId) && String(gift.id) === String(draft.giftId)) ||
                            (!draft.giftId &&
                              Boolean(draft.giftName) &&
                              stripCoinSuffix(gift.name) === stripCoinSuffix(draft.giftName));
                          const existingRule = findRuleForCatalogGift(rules, gift);
                          const imgUrl = safeRendererImageUrl(gift.imageUrl);
                          return (
                            <button
                              key={gift.id}
                              class={`catalog-chip ${isSelected ? 'is-selected' : ''} ${existingRule ? 'has-rule' : ''}`}
                              role="option"
                              aria-selected={isSelected}
                              type="button"
                              onClick={() => selectCatalogGiftInDraft(gift)}
                            >
                              {imgUrl ? (
                                <img src={imgUrl} alt="" loading="lazy" />
                              ) : (
                                <Icon name="gift" className="icon-sm" />
                              )}
                              <span class="catalog-chip-copy">
                                <strong>{gift.name}</strong>
                                <small>
                                  {formatNum(gift.coins)}{' '}
                                  {t(gift.coins === 1 ? 'common.coin' : 'common.coins')}
                                </small>
                              </span>
                              {existingRule && (
                                <span
                                  class="catalog-chip-check"
                                  title={t('sounds.assignedSoundTitle', {
                                    name: getSoundDisplayName(
                                      existingRule.soundId,
                                      customSounds,
                                      locale
                                    )
                                  })}
                                >
                                  <Icon name="check" />
                                </span>
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </>
                )}

                {draft.eventType === 'gift' && draft.manualGiftMode && (
                  <label class="field" style={{ marginBottom: '12px' }}>
                    <span class="field-label">{t('sounds.manualNameLabel')}</span>
                    <input
                      type="text"
                      maxLength={80}
                      placeholder={t('sounds.manualNamePlaceholder')}
                      value={draft.giftName}
                      onInput={(e) => {
                        const text = e.currentTarget.value;
                        const match =
                          text.trim() && !text.includes('*')
                            ? findCatalogGift(gifts, { giftName: text })
                            : null;
                        setDraft((prev) => ({
                          ...prev,
                          giftName: text,
                          giftId: match?.id || '',
                          giftImageUrl: match?.imageUrl || ''
                        }));
                      }}
                    />
                  </label>
                )}

                <div class="editor-fields">
                  <label class="field span-2">
                    <span class="field-label">{t('sounds.soundLabel')}</span>
                    <div class="sound-select-wrap">
                      <select
                        value={draft.soundId}
                        onChange={(e) => void handleDraftSoundChange(e.currentTarget.value)}
                      >
                        <SoundSelectOptions customSounds={customSounds} locale={locale} />
                      </select>
                      <button
                        class="icon-btn bordered"
                        type="button"
                        title={t('sounds.testSoundTitle')}
                        aria-label={t('sounds.testSoundTitle')}
                        onClick={() =>
                          void onPreviewSound(draft.soundId, draft.volumePercent / 100)
                        }
                      >
                        <Icon name="play" className="icon-sm" />
                      </button>
                    </div>
                  </label>

                  <label class="field">
                    <span class="field-label">
                      <span>{t('sounds.volumeLabel')}</span>
                      <strong>{draft.volumePercent}%</strong>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={150}
                      step={5}
                      value={draft.volumePercent}
                      onInput={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          volumePercent: Number(e.currentTarget.value)
                        }))
                      }
                    />
                  </label>
                </div>

                <button
                  type="button"
                  class={`disclosure-btn is-compact ${editorAdvancedOpen ? 'is-open' : ''}`}
                  aria-expanded={editorAdvancedOpen}
                  onClick={() => setEditorAdvancedOpen((prev) => !prev)}
                >
                  <span class="disclosure-left">
                    <Icon name="chevronRight" className="disclosure-chevron" />
                    <span>{t('common.advancedOptions')}</span>
                  </span>
                  <span class="disclosure-summary">{editorAdvancedSummary}</span>
                </button>

                {editorAdvancedOpen && (
                  <div class="disclosure-body is-compact">
                    {draft.eventType === 'gift' && (
                      <div
                        class="segmented"
                        role="group"
                        aria-label={t('sounds.giftModeAria')}
                        style={{ marginBottom: '10px' }}
                      >
                        <button
                          type="button"
                          class={`seg-btn ${editorMode === 'catalog' ? 'is-active' : ''}`}
                          onClick={() =>
                            setDraft((prev) => ({ ...prev, manualGiftMode: false }))
                          }
                        >
                          {t('sounds.modeCatalog')}
                        </button>
                        <button
                          type="button"
                          class={`seg-btn ${editorMode === 'any' ? 'is-active' : ''}`}
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              giftId: '',
                              giftName: '',
                              giftImageUrl: '',
                              manualGiftMode: false,
                              minCoins: 0
                            }))
                          }
                        >
                          {t('sounds.modeAny')}
                        </button>
                        <button
                          type="button"
                          class={`seg-btn ${editorMode === 'manual' ? 'is-active' : ''}`}
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              manualGiftMode: true,
                              giftId: '',
                              giftImageUrl: ''
                            }))
                          }
                        >
                          {t('sounds.modeManual')}
                        </button>
                      </div>
                    )}

                    <div class="editor-fields">
                      <label class="field">
                        <span class="field-label">{t('sounds.eventLabel')}</span>
                        <select
                          value={draft.eventType}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              eventType: e.currentTarget.value as EventType
                            }))
                          }
                        >
                          <option value="gift">{t('event.gift')}</option>
                          <option value="follow">{t('event.follow')}</option>
                          <option value="share">{t('event.share')}</option>
                          <option value="like">{t('event.like')}</option>
                          <option value="subscribe">{t('event.subscribe')}</option>
                          <option value="join">{t('event.joinOption')}</option>
                        </select>
                      </label>

                      {draft.eventType === 'gift' && (
                        <label class="field">
                          <span class="field-label">{t('sounds.minCoinsLabel')}</span>
                          <input
                            type="number"
                            min={0}
                            step={1}
                            value={draft.minCoins}
                            onInput={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                minCoins: Math.max(0, Number(e.currentTarget.value) || 0)
                              }))
                            }
                          />
                        </label>
                      )}

                      <label class="field">
                        <span class="field-label">{t('sounds.cooldownLabel')}</span>
                        <input
                          type="number"
                          min={0}
                          max={86400}
                          step={1}
                          value={draft.cooldownSeconds}
                          onInput={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              cooldownSeconds: Math.max(0, Number(e.currentTarget.value) || 0)
                            }))
                          }
                        />
                      </label>
                    </div>
                  </div>
                )}

                <div class="editor-foot">
                  <button
                    class="btn btn-ghost btn-sm"
                    type="button"
                    onClick={() => setEditorOpen(false)}
                  >
                    {t('common.cancel')}
                  </button>
                  <button class="btn btn-primary btn-sm" type="submit">
                    {t('sounds.saveRule')}
                  </button>
                </div>
              </form>
            </div>
          )}

          <div class="group-label">
            <span>{t('sounds.configuredGifts')}</span>
            <span class="tabular">{specificGiftRules.length}</span>
          </div>
          <div class="surface-box">
            {specificGiftRules.length === 0 ? (
              <div class="empty-state">
                <span>
                  {t('sounds.emptyConfiguredPrefix')}
                  <strong>{t('sounds.newRule')}</strong>
                  {t('sounds.emptyConfiguredSuffix')}
                </span>
              </div>
            ) : (
              specificGiftRules.map((rule) => {
                const catalogGift = findCatalogGift(gifts, {
                  giftId: rule.giftId,
                  giftName: rule.giftName
                });
                const imgUrl = safeRendererImageUrl(
                  rule.giftImageUrl || catalogGift?.imageUrl || ''
                );
                const title = rule.giftName || catalogGift?.name || t('common.giftCap');
                const coins = catalogGift?.coins || rule.minCoins || 1;
                const enabled = rule.enabled !== false;
                const volPct = Math.round((rule.volume ?? 1) * 100);
                return (
                  <div
                    key={rule.id}
                    class={`rule-row ${enabled ? '' : 'is-disabled'}`}
                    role="button"
                    tabIndex={0}
                    onClick={(e) => {
                      if (shouldIgnoreRowClick(e.target)) return;
                      openEditorForRule(rule);
                    }}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openEditorForRule(rule);
                      }
                    }}
                  >
                    <span class="rule-icon">
                      {imgUrl ? (
                        <img src={imgUrl} alt={title} loading="lazy" />
                      ) : (
                        <Icon name="gift" />
                      )}
                    </span>
                    <span class="rule-copy">
                      <strong>{title}</strong>
                      <small>
                        {formatNum(coins)} {t(coins === 1 ? 'common.coin' : 'common.coins')} ·{' '}
                        {t('sounds.volShort', { percent: volPct })}
                        {rule.cooldownSeconds > 0 ? ` · ${rule.cooldownSeconds}s` : ''}
                      </small>
                    </span>
                    <select
                      aria-label={t('sounds.soundSelectAria', { name: title })}
                      data-stop="true"
                      value={rule.soundId}
                      onChange={(e) =>
                        void handleSpecificRuleSoundChange(rule, e.currentTarget.value)
                      }
                    >
                      <SoundSelectOptions customSounds={customSounds} locale={locale} />
                    </select>
                    <div class="rule-actions" data-stop="true">
                      <button
                        class="icon-btn"
                        type="button"
                        title={t('sounds.listenRuleTitle', { name: title })}
                        aria-label={t('sounds.listenRuleTitle', { name: title })}
                        onClick={() => void onPreviewSound(rule.soundId, rule.volume ?? 1)}
                      >
                        <Icon name="play" className="icon-sm" />
                      </button>
                      <label
                        class="switch"
                        title={enabled ? t('sounds.muteRuleTitle') : t('sounds.enableRuleTitle')}
                      >
                        <input
                          type="checkbox"
                          aria-label={t('sounds.enableRuleAria', { name: title })}
                          checked={enabled}
                          onChange={(e) =>
                            void handleToggleRuleEnabled(rule, e.currentTarget.checked, title)
                          }
                        />
                        <span />
                      </label>
                      <button
                        class="icon-btn icon-btn-danger"
                        type="button"
                        title={t('sounds.deleteRuleTitle', { name: title })}
                        aria-label={t('sounds.deleteRuleTitle', { name: title })}
                        onClick={() => void handleSpecificRuleDelete(rule)}
                      >
                        <Icon name="trash" className="icon-sm" />
                      </button>
                    </div>
                    <Icon name="chevronRight" className="row-chevron" />
                  </div>
                );
              })
            )}
          </div>

          <div class="group-label">
            <span>{t('sounds.generalEvents')}</span>
          </div>
          <div class="surface-box">
            {quickRules.map((item) => {
              const rule = findGeneralRule(rules, item.type);
              const soundId = rule?.soundId || item.soundId;
              const enabled = rule ? rule.enabled !== false : true;
              return (
                <div
                  key={item.type}
                  class={`rule-row ${enabled ? '' : 'is-disabled'}`}
                  role="button"
                  tabIndex={0}
                  onClick={(e) => {
                    if (shouldIgnoreRowClick(e.target)) return;
                    if (rule) openEditorForRule(rule);
                    else openEditorForRule(null, true);
                  }}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (rule) openEditorForRule(rule);
                      else openEditorForRule(null, true);
                    }
                  }}
                >
                  <span class="rule-icon">
                    <Icon name={item.icon} />
                  </span>
                  <span class="rule-copy">
                    <strong>{item.label}</strong>
                    <small>{item.description}</small>
                  </span>
                  <select
                    aria-label={t('sounds.soundSelectAria', { name: item.label })}
                    data-stop="true"
                    value={soundId}
                    onChange={(e) =>
                      void handleQuickRuleSoundChange(item, rule, e.currentTarget.value)
                    }
                  >
                    <SoundSelectOptions customSounds={customSounds} locale={locale} />
                  </select>
                  <div class="rule-actions" data-stop="true">
                    <button
                      class="icon-btn"
                      type="button"
                      title={t('sounds.listenRuleTitle', { name: item.label })}
                      aria-label={t('sounds.listenRuleTitle', { name: item.label })}
                      onClick={() => void onPreviewSound(soundId, rule?.volume ?? 1)}
                    >
                      <Icon name="play" className="icon-sm" />
                    </button>
                    <label
                      class="switch"
                      title={enabled ? t('sounds.disable') : t('sounds.enable')}
                    >
                      <input
                        type="checkbox"
                        aria-label={t('sounds.enableSoundAria', { name: item.label })}
                        checked={enabled}
                        onChange={(e) =>
                          void handleQuickRuleToggle(item, rule, e.currentTarget.checked)
                        }
                      />
                      <span />
                    </label>
                  </div>
                  <Icon name="chevronRight" className="row-chevron" />
                </div>
              );
            })}

            {extraGeneralRules.map((rule) => {
              const enabled = rule.enabled !== false;
              const label =
                rule.eventType === 'gift'
                  ? t('sounds.giftMinCoinsTitle', { count: formatNum(rule.minCoins) })
                  : eventLabels[rule.eventType] || rule.eventType;
              return (
                <div
                  key={rule.id}
                  class={`rule-row ${enabled ? '' : 'is-disabled'}`}
                  role="button"
                  tabIndex={0}
                  onClick={(e) => {
                    if (shouldIgnoreRowClick(e.target)) return;
                    openEditorForRule(rule);
                  }}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openEditorForRule(rule);
                    }
                  }}
                >
                  <span class="rule-icon">
                    <Icon name={EVENT_ICON_MAP[rule.eventType] || 'music'} />
                  </span>
                  <span class="rule-copy">
                    <strong>{label}</strong>
                    <small>
                      {t('sounds.volShort', { percent: Math.round((rule.volume ?? 1) * 100) })}
                      {rule.cooldownSeconds > 0 ? ` · ${rule.cooldownSeconds}s` : ''}
                    </small>
                  </span>
                  <select
                    aria-label={t('sounds.soundSelectAria', { name: label })}
                    data-stop="true"
                    value={rule.soundId}
                    onChange={(e) =>
                      void handleSpecificRuleSoundChange(rule, e.currentTarget.value)
                    }
                  >
                    <SoundSelectOptions customSounds={customSounds} locale={locale} />
                  </select>
                  <div class="rule-actions" data-stop="true">
                    <button
                      class="icon-btn"
                      type="button"
                      title={t('sounds.listenRuleTitle', { name: label })}
                      aria-label={t('sounds.listenRuleTitle', { name: label })}
                      onClick={() => void onPreviewSound(rule.soundId, rule.volume ?? 1)}
                    >
                      <Icon name="play" className="icon-sm" />
                    </button>
                    <label
                      class="switch"
                      title={enabled ? t('sounds.disable') : t('sounds.enable')}
                    >
                      <input
                        type="checkbox"
                        aria-label={t('sounds.enableRuleAria', { name: label })}
                        checked={enabled}
                        onChange={(e) =>
                          void handleToggleRuleEnabled(rule, e.currentTarget.checked, label)
                        }
                      />
                      <span />
                    </label>
                    <button
                      class="icon-btn icon-btn-danger"
                      type="button"
                      title={t('sounds.deleteExtraTitle', { name: label })}
                      aria-label={t('sounds.deleteExtraTitle', { name: label })}
                      onClick={() => void handleSpecificRuleDelete(rule)}
                    >
                      <Icon name="trash" className="icon-sm" />
                    </button>
                  </div>
                  <Icon name="chevronRight" className="row-chevron" />
                </div>
              );
            })}
          </div>
        </section>

        <aside class="surface-box activity-panel" aria-label={t('sounds.activity.title')}>
          <div class="activity-head">
            <h2>{t('sounds.activity.title')}</h2>
            <button
              class={`btn ${testBarOpen ? 'btn-secondary' : 'btn-ghost'} btn-sm`}
              type="button"
              aria-expanded={testBarOpen}
              aria-controls="activityTestToolbar"
              onClick={() => setTestBarOpen((prev) => !prev)}
            >
              <Icon name="play" className="icon-sm" />
              {t('sounds.activity.testAlert')}
            </button>
          </div>

          {testBarOpen && (
            <div
              id="activityTestToolbar"
              class="test-strip"
              role="group"
              aria-label={t('sounds.activity.sendGroupAria')}
            >
              <span class="test-strip-label">{t('sounds.activity.sendPrefix')}</span>
              {(['gift', 'follow', 'share', 'like', 'chat'] as const).map((type) => (
                <button
                  key={type}
                  class="test-pill"
                  type="button"
                  onClick={() => void onTestEvent(type)}
                >
                  {eventLabels[type]}
                </button>
              ))}
            </div>
          )}

          <div class="activity-feed">
            {state.activity.length === 0 ? (
              <div class="empty-state">
                <strong>{t('sounds.activity.emptyTitle')}</strong>
                <span>{t('sounds.activity.emptyBody')}</span>
                <button
                  class="btn btn-secondary btn-sm mt-1"
                  type="button"
                  onClick={() => void onTestEvent('gift')}
                >
                  <Icon name="play" className="icon-sm" />
                  {t('sounds.activity.sendTest')}
                </button>
              </div>
            ) : (
              state.activity.map((item) => {
                const safeImg = safeRendererImageUrl(item.giftImageUrl);
                return (
                  <div key={item.id} class={`activity-row ${item.test ? 'is-test' : ''}`}>
                    <span class="activity-icon">
                      {safeImg ? (
                        <img src={safeImg} alt="" loading="lazy" />
                      ) : (
                        <Icon name={EVENT_ICON_MAP[item.type] || 'music'} className="icon-sm" />
                      )}
                    </span>
                    <div class="activity-body">
                      <div class="activity-line">
                        <strong>{item.displayName || item.username}</strong>{' '}
                        <ActivityDetail item={item} />
                        {item.test && <em>{t('sounds.activity.testSuffix')}</em>}
                      </div>
                      {item.played && item.soundName && (
                        <div class="activity-meta">
                          <span class="activity-sound-tag">
                            <Icon name="music" />
                            {item.soundName}
                          </span>
                        </div>
                      )}
                    </div>
                    <span class="activity-coins tabular">
                      {item.coins > 0 ? formatNum(item.coins) : ''}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
