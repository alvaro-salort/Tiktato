import type { TargetedSubmitEvent } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type {
  ActivityItem,
  AlertRule,
  AppState,
  EventType,
  GiftCatalogItem,
  SoundFile
} from '../../shared/types';
import { BUILTIN_SOUNDS, formatNumber, normalizeGiftText, stripCoinSuffix } from '../../shared/utils';
import {
  EVENT_LABELS,
  QUICK_RULES,
  cleanGiftDisplayName,
  defaultSoundForNewGiftRule,
  findCatalogGift,
  findGeneralRule,
  findRuleForCatalogGift,
  getExtraGeneralRules,
  getFeaturedGiftsWithConfigured,
  getSoundDisplayName,
  getSpecificGiftRules,
  safeRendererImageUrl
} from '../lib/helpers';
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

function SoundSelectOptions({ customSounds }: { customSounds: readonly SoundFile[] }) {
  return (
    <>
      {customSounds.length > 0 && (
        <optgroup label="Tus sonidos">
          {customSounds.map((sound) => (
            <option key={sound.id} value={sound.id}>
              {sound.name}
            </option>
          ))}
        </optgroup>
      )}
      <optgroup label="Sonidos incluidos">
        {BUILTIN_SOUNDS.map((sound) => (
          <option key={sound.id} value={sound.id}>
            {sound.name}
          </option>
        ))}
      </optgroup>
      <option value="__import__">+ Subir audio…</option>
    </>
  );
}

function ActivityDetail({ item }: { item: ActivityItem }) {
  if (item.type === 'gift') {
    return (
      <>
        envió <strong>{item.giftName || 'un regalo'}</strong>
        {item.repeatCount > 1 ? ` ×${formatNumber(item.repeatCount)}` : ''}
      </>
    );
  }
  if (item.type === 'follow') return <>empezó a seguirte</>;
  if (item.type === 'share') return <>compartió el directo</>;
  if (item.type === 'subscribe') return <>se suscribió al canal</>;
  if (item.type === 'join') return <>entró al directo</>;
  if (item.type === 'chat') return <em>{item.comment || ''}</em>;
  return <>envió {formatNumber(item.repeatCount)} likes</>;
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
      `${rule.giftName || 'Regalo'}: ${getSoundDisplayName(soundId, customSounds)}`
    );
  };

  const handleSpecificRuleDelete = async (rule: AlertRule) => {
    const ok = await onConfirm({
      title: 'Eliminar regla',
      message: `La regla de «${rule.giftName || EVENT_LABELS[rule.eventType]}» dejará de sonar. ¿Quieres eliminarla?`,
      acceptLabel: 'Eliminar regla',
      destructive: true
    });
    if (!ok) return;
    await onSaveRules(
      rules.filter((item) => item.id !== rule.id),
      `Regla de ${rule.giftName || EVENT_LABELS[rule.eventType]} eliminada`
    );
  };

  const handleToggleRuleEnabled = async (rule: AlertRule, enabled: boolean, label: string) => {
    const updated = rules.map((item) => (item.id === rule.id ? { ...item, enabled } : item));
    await onSaveRules(updated, enabled ? `${label} activado` : `${label} desactivado`);
  };

  const handleQuickRuleSoundChange = async (
    template: (typeof QUICK_RULES)[number],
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
    await onSaveRules(nextRules, `${template.label}: sonido actualizado`);
  };

  const handleQuickRuleToggle = async (
    template: (typeof QUICK_RULES)[number],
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
      enabled ? `${template.label} activado` : `${template.label} desactivado`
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
      existingIdx >= 0 ? 'Regla actualizada' : 'Regla añadida'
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
    EVENT_LABELS[draft.eventType] || draft.eventType,
    editorMode === 'any'
      ? 'Cualquier regalo'
      : editorMode === 'manual'
        ? 'Manual (*)'
        : '',
    draft.eventType === 'gift'
      ? draft.minCoins > 0
        ? `Mín. ${formatNumber(draft.minCoins)} ${draft.minCoins === 1 ? 'moneda' : 'monedas'}`
        : 'Sin mínimo'
      : '',
    draft.cooldownSeconds > 0 ? `${draft.cooldownSeconds}s cooldown` : 'Sin cooldown'
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div id="panel-sounds" class="tab-panel" role="tabpanel" aria-labelledby="tab-sounds">
      <div class="sounds-grid">
        <section>
          <div class="view-head">
            <div class="view-head-left">
              <h1 class="view-title">Sonidos y reglas</h1>
            </div>
            <div class="view-actions">
              <button
                class="btn btn-ghost btn-sm"
                type="button"
                onClick={onOpenSoundsLibrary}
              >
                <Icon name="library" className="icon-sm" />
                Biblioteca
              </button>
              <button
                class="btn btn-ghost btn-sm"
                type="button"
                onClick={() => void onImportSound()}
              >
                <Icon name="upload" className="icon-sm" />
                Subir audio
              </button>
              <button
                class="icon-btn bordered"
                type="button"
                title="Opciones de audio y combos"
                aria-label="Opciones de audio y combos"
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
                Nueva regla
              </button>
            </div>
          </div>

          <div class="group-label first">
            <span>Regalos destacados</span>
          </div>
          <div class="gifts-grid" aria-label="Regalos destacados">
            {featuredGifts.map((gift) => {
              const existing = findRuleForCatalogGift(rules, gift);
              const displayName = cleanGiftDisplayName(gift.name);
              const meta = existing
                ? getSoundDisplayName(existing.soundId, customSounds)
                : `${formatNumber(gift.coins)} ${gift.coins === 1 ? 'moneda' : 'monedas'}`;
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
            <div ref={editorRef} class="editor-panel" aria-label="Editor de regla">
              <div class="editor-head">
                <h3>
                  {draft.editingId
                    ? `Editar regla · ${draft.giftName || EVENT_LABELS[draft.eventType]}`
                    : draft.giftName
                      ? `Nueva regla · ${draft.giftName}`
                      : 'Nueva regla'}
                </h3>
                <button
                  class="icon-btn"
                  type="button"
                  aria-label="Cerrar editor"
                  title="Cerrar editor"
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
                          placeholder="Buscar regalo o monedas"
                          aria-label="Buscar regalo en el catálogo"
                          value={giftSearch}
                          onInput={(e) => setGiftSearch(e.currentTarget.value)}
                        />
                      </div>
                      <button
                        class="icon-btn bordered"
                        type="button"
                        disabled={refreshingGifts}
                        onClick={() => void handleRefreshCatalog()}
                        title="Actualizar catálogo de regalos"
                        aria-label="Actualizar catálogo de regalos"
                      >
                        <Icon name="refresh" className="icon-sm" />
                      </button>
                    </div>

                    <div
                      class="catalog-mini-grid"
                      role="listbox"
                      aria-label="Catálogo visual de regalos"
                    >
                      {filteredCatalog.length === 0 ? (
                        <div class="catalog-empty">
                          No se encontró ese regalo. Usa «Manual (*)» en Opciones avanzadas o actualiza el catálogo.
                        </div>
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
                                  {formatNumber(gift.coins)}{' '}
                                  {gift.coins === 1 ? 'moneda' : 'monedas'}
                                </small>
                              </span>
                              {existingRule && (
                                <span
                                  class="catalog-chip-check"
                                  title={`Sonido asignado: ${getSoundDisplayName(existingRule.soundId, customSounds)}`}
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
                    <span class="field-label">Nombre o patrón con comodín (*)</span>
                    <input
                      type="text"
                      maxLength={80}
                      placeholder="Ej: Rosa, *corazón*, León"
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
                    <span class="field-label">Sonido</span>
                    <div class="sound-select-wrap">
                      <select
                        value={draft.soundId}
                        onChange={(e) => void handleDraftSoundChange(e.currentTarget.value)}
                      >
                        <SoundSelectOptions customSounds={customSounds} />
                      </select>
                      <button
                        class="icon-btn bordered"
                        type="button"
                        title="Probar sonido"
                        aria-label="Probar sonido"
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
                      <span>Volumen</span>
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
                    <span>Opciones avanzadas</span>
                  </span>
                  <span class="disclosure-summary">{editorAdvancedSummary}</span>
                </button>

                {editorAdvancedOpen && (
                  <div class="disclosure-body is-compact">
                    {draft.eventType === 'gift' && (
                      <div class="segmented" role="group" aria-label="Modo de regalo" style={{ marginBottom: '10px' }}>
                        <button
                          type="button"
                          class={`seg-btn ${editorMode === 'catalog' ? 'is-active' : ''}`}
                          onClick={() =>
                            setDraft((prev) => ({ ...prev, manualGiftMode: false }))
                          }
                        >
                          Catálogo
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
                          Cualquiera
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
                          Manual (*)
                        </button>
                      </div>
                    )}

                    <div class="editor-fields">
                      <label class="field">
                        <span class="field-label">Evento</span>
                        <select
                          value={draft.eventType}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              eventType: e.currentTarget.value as EventType
                            }))
                          }
                        >
                          <option value="gift">Regalo</option>
                          <option value="follow">Follow</option>
                          <option value="share">Share</option>
                          <option value="like">Like</option>
                          <option value="subscribe">Suscripción</option>
                          <option value="join">Entrada (Join)</option>
                        </select>
                      </label>

                      {draft.eventType === 'gift' && (
                        <label class="field">
                          <span class="field-label">Mínimo de monedas</span>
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
                        <span class="field-label">Cooldown (seg)</span>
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
                    Cancelar
                  </button>
                  <button class="btn btn-primary btn-sm" type="submit">
                    Guardar regla
                  </button>
                </div>
              </form>
            </div>
          )}

          <div class="group-label">
            <span>Regalos configurados</span>
            <span class="tabular">{specificGiftRules.length}</span>
          </div>
          <div class="surface-box">
            {specificGiftRules.length === 0 ? (
              <div class="empty-state">
                <span>
                  Elige un regalo destacado arriba o pulsa <strong>Nueva regla</strong> para asignarle un sonido.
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
                const title = rule.giftName || catalogGift?.name || 'Regalo';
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
                        {formatNumber(coins)} {coins === 1 ? 'moneda' : 'monedas'} · {volPct}% vol
                        {rule.cooldownSeconds > 0 ? ` · ${rule.cooldownSeconds}s` : ''}
                      </small>
                    </span>
                    <select
                      aria-label={`Sonido para ${title}`}
                      data-stop="true"
                      value={rule.soundId}
                      onChange={(e) =>
                        void handleSpecificRuleSoundChange(rule, e.currentTarget.value)
                      }
                    >
                      <SoundSelectOptions customSounds={customSounds} />
                    </select>
                    <div class="rule-actions" data-stop="true">
                      <button
                        class="icon-btn"
                        type="button"
                        title={`Escuchar sonido de ${title}`}
                        aria-label={`Escuchar sonido de ${title}`}
                        onClick={() => void onPreviewSound(rule.soundId, rule.volume ?? 1)}
                      >
                        <Icon name="play" className="icon-sm" />
                      </button>
                      <label class="switch" title={enabled ? 'Silenciar regla' : 'Activar regla'}>
                        <input
                          type="checkbox"
                          aria-label={`Activar regla de ${title}`}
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
                        title={`Eliminar regla de ${title}`}
                        aria-label={`Eliminar regla de ${title}`}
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
            <span>Eventos generales</span>
          </div>
          <div class="surface-box">
            {QUICK_RULES.map((item) => {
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
                    aria-label={`Sonido para ${item.label}`}
                    data-stop="true"
                    value={soundId}
                    onChange={(e) =>
                      void handleQuickRuleSoundChange(item, rule, e.currentTarget.value)
                    }
                  >
                    <SoundSelectOptions customSounds={customSounds} />
                  </select>
                  <div class="rule-actions" data-stop="true">
                    <button
                      class="icon-btn"
                      type="button"
                      title={`Escuchar sonido de ${item.label}`}
                      aria-label={`Escuchar sonido de ${item.label}`}
                      onClick={() => void onPreviewSound(soundId, rule?.volume ?? 1)}
                    >
                      <Icon name="play" className="icon-sm" />
                    </button>
                    <label class="switch" title={enabled ? 'Desactivar' : 'Activar'}>
                      <input
                        type="checkbox"
                        aria-label={`Activar sonido para ${item.label}`}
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
                  ? `Regalo ≥ ${formatNumber(rule.minCoins)} monedas`
                  : EVENT_LABELS[rule.eventType] || rule.eventType;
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
                      {Math.round((rule.volume ?? 1) * 100)}% vol
                      {rule.cooldownSeconds > 0 ? ` · ${rule.cooldownSeconds}s` : ''}
                    </small>
                  </span>
                  <select
                    aria-label={`Sonido para ${label}`}
                    data-stop="true"
                    value={rule.soundId}
                    onChange={(e) =>
                      void handleSpecificRuleSoundChange(rule, e.currentTarget.value)
                    }
                  >
                    <SoundSelectOptions customSounds={customSounds} />
                  </select>
                  <div class="rule-actions" data-stop="true">
                    <button
                      class="icon-btn"
                      type="button"
                      title={`Escuchar sonido de ${label}`}
                      aria-label={`Escuchar sonido de ${label}`}
                      onClick={() => void onPreviewSound(rule.soundId, rule.volume ?? 1)}
                    >
                      <Icon name="play" className="icon-sm" />
                    </button>
                    <label class="switch" title={enabled ? 'Desactivar' : 'Activar'}>
                      <input
                        type="checkbox"
                        aria-label={`Activar regla de ${label}`}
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
                      title={`Eliminar ${label}`}
                      aria-label={`Eliminar ${label}`}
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

        <aside class="surface-box activity-panel" aria-label="Actividad en vivo">
          <div class="activity-head">
            <h2>Actividad en vivo</h2>
            <button
              class={`btn ${testBarOpen ? 'btn-secondary' : 'btn-ghost'} btn-sm`}
              type="button"
              aria-expanded={testBarOpen}
              aria-controls="activityTestToolbar"
              onClick={() => setTestBarOpen((prev) => !prev)}
            >
              <Icon name="play" className="icon-sm" />
              Probar alerta
            </button>
          </div>

          {testBarOpen && (
            <div
              id="activityTestToolbar"
              class="test-strip"
              role="group"
              aria-label="Enviar evento de prueba"
            >
              <span class="test-strip-label">Enviar:</span>
              {(['gift', 'follow', 'share', 'like', 'chat'] as const).map((type) => (
                <button
                  key={type}
                  class="test-pill"
                  type="button"
                  onClick={() => void onTestEvent(type)}
                >
                  {EVENT_LABELS[type]}
                </button>
              ))}
            </div>
          )}

          <div class="activity-feed">
            {state.activity.length === 0 ? (
              <div class="empty-state">
                <strong>Todavía no hay eventos</strong>
                <span>Al conectar tu directo aparecerán aquí los regalos, follows y mensajes.</span>
                <button
                  class="btn btn-secondary btn-sm mt-1"
                  type="button"
                  onClick={() => void onTestEvent('gift')}
                >
                  <Icon name="play" className="icon-sm" />
                  Enviar evento de prueba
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
                        {item.test && <em> (prueba)</em>}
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
                      {item.coins > 0 ? formatNumber(item.coins) : ''}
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
