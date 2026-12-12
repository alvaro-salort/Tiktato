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
  deriveConnectionUiState,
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
  usernameDraft: string;
  onUsernameDraftChange: (value: string) => void;
  onConnect: (username: string) => Promise<void>;
  onDisconnect: () => Promise<void>;
  onSaveRules: (rules: AlertRule[], toastMessage?: string) => Promise<boolean>;
  onToggleStreakRepeat: (enabled: boolean) => Promise<boolean>;
  onImportSound: () => Promise<SoundFile | null>;
  onPreviewSound: (soundId: string, volume?: number) => Promise<void>;
  onRefreshGifts: () => Promise<void>;
  onOpenSoundsLibrary: () => void;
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
              ♪ {sound.name}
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

export function SoundsView({
  state,
  usernameDraft,
  onUsernameDraftChange,
  onConnect,
  onDisconnect,
  onSaveRules,
  onToggleStreakRepeat,
  onImportSound,
  onPreviewSound,
  onRefreshGifts,
  onOpenSoundsLibrary,
  onTestEvent,
  onConfirm,
  onShowToast
}: SoundsViewProps) {
  const [editorOpen, setEditorOpen] = useState(false);
  const [draft, setDraft] = useState<RuleDraft>(() => createEmptyDraft(state.sounds));
  const [giftSearch, setGiftSearch] = useState('');
  const [refreshingGifts, setRefreshingGifts] = useState(false);
  const [testToolsOpen, setTestToolsOpen] = useState(false);

  const editorRef = useRef<HTMLDivElement>(null);
  const giftSearchRef = useRef<HTMLInputElement>(null);
  const usernameInputRef = useRef<HTMLInputElement>(null);

  const conn = deriveConnectionUiState(state.status);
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
      setEditorOpen(true);
      if (focusSearch) {
        window.setTimeout(() => giftSearchRef.current?.focus(), 40);
      }
      return;
    }

    let resolvedGiftId = rule.giftId || '';
    let resolvedImage = rule.giftImageUrl || '';
    if (!resolvedGiftId && rule.giftName && rule.eventType === 'gift' && !rule.giftName.includes('*')) {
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
    setEditorOpen(true);
  };

  const openEditorForPresetGift = (gift: GiftCatalogItem) => {
    const existing = findRuleForCatalogGift(rules, gift);
    if (existing) {
      openEditorForRule(existing);
      onShowToast(`Editando sonido de ${existing.giftName || cleanGiftDisplayName(gift.name)}`);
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
    setEditorOpen(true);
    onShowToast(`Configurando sonido para ${cleanName}: elige un sonido y guarda la regla`);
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

  const handleConnectSubmit = async (e: TargetedSubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (conn.disableConnect) return;
    const cleaned = usernameDraft.trim();
    if (!cleaned) {
      onShowToast('Escribe el usuario de TikTok que está en directo.', 'error');
      usernameInputRef.current?.focus();
      return;
    }
    await onConnect(cleaned);
  };

  const handleSpecificRuleSoundChange = async (rule: AlertRule, nextValue: string) => {
    let soundId = nextValue;
    if (soundId === '__import__') {
      const imported = await onImportSound();
      if (!imported) return;
      soundId = imported.id;
    }
    const updated = rules.map((item) => (item.id === rule.id ? { ...item, soundId } : item));
    await onSaveRules(updated, `${rule.giftName || 'Regalo'}: ${getSoundDisplayName(soundId, customSounds)}`);
  };

  const handleSpecificRuleDelete = async (rule: AlertRule) => {
    const ok = await onConfirm({
      title: 'Eliminar regla',
      message: `La regla de «${rule.giftName || EVENT_LABELS[rule.eventType]}» dejará de sonar. ¿Quieres eliminarla?`,
      acceptLabel: 'Eliminar',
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

  const selectedCatalogGift =
    draft.eventType === 'gift' && !draft.manualGiftMode
      ? findCatalogGift(gifts, { giftId: draft.giftId, giftName: draft.giftName })
      : null;

  return (
    <div id="panel-sounds" class="tab-panel" role="tabpanel" aria-labelledby="tab-sounds">
      {/* Banner superior: conexión y métricas */}
      <header class="card card-banner">
        <div class="banner-connect">
          <form class="connect-form" onSubmit={handleConnectSubmit}>
            <label class="input-prefix" for="username">
              <span class="prefix-symbol" aria-hidden="true">
                @
              </span>
              <input
                ref={usernameInputRef}
                id="username"
                name="username"
                autocomplete="off"
                placeholder="usuario"
                maxLength={80}
                aria-label="Usuario de TikTok LIVE"
                value={usernameDraft}
                disabled={conn.disableConnect}
                onInput={(e) => onUsernameDraftChange(e.currentTarget.value)}
              />
            </label>
            <button class="btn btn-primary" type="submit" disabled={conn.disableConnect}>
              {conn.isConnecting ? (conn.isReconnecting ? 'Buscando…' : 'Conectando…') : 'Conectar'}
            </button>
            <button
              class="btn btn-ghost"
              type="button"
              disabled={!conn.canDisconnect}
              onClick={() => void onDisconnect()}
            >
              Desconectar
            </button>
          </form>
        </div>

        <div class="banner-stats" aria-label="Resumen de la sesión">
          <div class="metric-tile" title="Espectadores en vivo">
            <Icon name="eye" />
            <div class="metric-value">
              <strong>{formatNumber(state.status?.viewerCount || 0)}</strong>
              <small>Viendo</small>
            </div>
          </div>
          <div class="metric-tile" title="Regalos recibidos">
            <Icon name="gift" />
            <div class="metric-value">
              <strong>{formatNumber(state.stats?.gifts ?? 0)}</strong>
              <small>Regalos</small>
            </div>
          </div>
          <div class="metric-tile" title="Monedas acumuladas">
            <Icon name="coins" />
            <div class="metric-value">
              <strong>{formatNumber(state.stats?.coins ?? 0)}</strong>
              <small>Monedas</small>
            </div>
          </div>
          <div class="metric-tile" title="Nuevos seguidores">
            <Icon name="follow" />
            <div class="metric-value">
              <strong>{formatNumber(state.stats?.follows ?? 0)}</strong>
              <small>Follows</small>
            </div>
          </div>
        </div>
      </header>

      {/* Espacio de trabajo en 2 columnas */}
      <div class="sounds-workspace-grid">
        {/* Columna izquierda: Sonidos y reglas */}
        <section class="card card-sounds">
          <header class="card-head">
            <div class="card-title-group">
              <div class="card-icon-badge">
                <Icon name="music" />
              </div>
              <div>
                <h2>Sonidos por regalos y eventos</h2>
                <p>Asigna un sonido a cada regalo o evento del directo.</p>
              </div>
            </div>
            <div class="card-actions">
              <button
                class="btn btn-secondary btn-small"
                type="button"
                onClick={() => openEditorForRule(null, true)}
              >
                + Nueva regla
              </button>
            </div>
          </header>

          <div class="card-body card-scrollable">
            {/* Barra rápida de regalos destacados */}
            <div class="gift-presets-wrap">
              <div class="gift-presets-header">
                <span class="gift-presets-title">Personalización rápida de regalos</span>
                <span class="gift-presets-hint">
                  Toca cualquier regalo para abrir el editor y elegir su sonido.
                </span>
              </div>
              <div class="gift-presets" aria-label="Regalos destacados">
                {featuredGifts.map((gift) => {
                  const existing = findRuleForCatalogGift(rules, gift);
                  const displayName = cleanGiftDisplayName(gift.name);
                  const assignedSound = existing
                    ? getSoundDisplayName(existing.soundId, customSounds)
                    : '';
                  const imgUrl = safeRendererImageUrl(gift.imageUrl);
                  return (
                    <button
                      key={`${gift.id}:${displayName}`}
                      class={`gift-preset-chip ${existing ? 'is-configured' : ''}`}
                      type="button"
                      title={
                        existing
                          ? `${displayName}: ${assignedSound} · Toca para editar`
                          : `Configurar sonido para ${displayName}`
                      }
                      onClick={() => openEditorForPresetGift(gift)}
                    >
                      <span class="preset-thumb-wrap">
                        {imgUrl ? (
                          <img src={imgUrl} alt={displayName} loading="lazy" />
                        ) : (
                          <Icon name="gift" />
                        )}
                        {existing && (
                          <span class="preset-check" aria-hidden="true">
                            ✓
                          </span>
                        )}
                      </span>
                      <span class="preset-text-wrap">
                        <span class="preset-name">{displayName}</span>
                        <span class="preset-meta">
                          {existing ? (
                            <span class="preset-sound">{assignedSound}</span>
                          ) : (
                            <span class="preset-add">+ Personalizar</span>
                          )}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Editor inline de regla */}
            {editorOpen && (
              <div ref={editorRef} class="rule-form-wrap">
                <div class="rule-form-head">
                  <strong>
                    {draft.editingId ? 'Editar regla de sonido' : 'Nueva regla de sonido'}
                  </strong>
                  <button
                    class="icon-btn"
                    type="button"
                    aria-label="Cerrar editor"
                    onClick={() => setEditorOpen(false)}
                  >
                    <Icon name="close" />
                  </button>
                </div>

                <form class="rule-form" onSubmit={handleSaveDraft}>
                  {draft.eventType === 'gift' && (
                    <div class="gift-picker-box span-3">
                      <div class="gift-picker-toolbar">
                        <span class="gift-picker-label">
                          Elige un regalo{' '}
                          {gifts.length > 0 && (
                            <small>({formatNumber(gifts.length)} disponibles)</small>
                          )}
                        </span>
                        <div class="gift-picker-search-row">
                          <input
                            ref={giftSearchRef}
                            type="search"
                            autocomplete="off"
                            placeholder="Buscar regalo o monedas…"
                            aria-label="Buscar regalo en el catálogo"
                            value={giftSearch}
                            onInput={(e) => setGiftSearch(e.currentTarget.value)}
                          />
                          <button
                            class="btn btn-tiny btn-ghost"
                            type="button"
                            disabled={refreshingGifts}
                            onClick={() => void handleRefreshCatalog()}
                            title="Descargar catálogo actualizado de regalos de TikTok"
                          >
                            <Icon name="refresh" />
                            {refreshingGifts ? 'Actualizando…' : 'Actualizar catálogo'}
                          </button>
                          <button
                            class={`btn btn-tiny ${!draft.giftId && !draft.giftName && !draft.manualGiftMode ? 'btn-secondary' : 'btn-ghost'}`}
                            type="button"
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
                            class={`btn btn-tiny ${draft.manualGiftMode ? 'btn-secondary' : 'btn-ghost'}`}
                            type="button"
                            onClick={() =>
                              setDraft((prev) => ({
                                ...prev,
                                manualGiftMode: !prev.manualGiftMode,
                                giftId: !prev.manualGiftMode ? '' : prev.giftId,
                                giftImageUrl: !prev.manualGiftMode ? '' : prev.giftImageUrl
                              }))
                            }
                          >
                            Manual / comodín *
                          </button>
                        </div>
                      </div>

                      {/* Resumen de selección actual o input manual */}
                      {draft.manualGiftMode ? (
                        <label class="field gift-manual-field">
                          <span>Nombre del regalo o patrón con comodín (*)</span>
                          <input
                            type="text"
                            maxLength={80}
                            placeholder="Ej: Rosa, *corazón*, León…"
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
                      ) : (
                        <div class="gift-selection-summary">
                          {selectedCatalogGift || draft.giftName ? (
                            <>
                              {safeRendererImageUrl(
                                draft.giftImageUrl || selectedCatalogGift?.imageUrl
                              ) ? (
                                <img
                                  class="gift-summary-img"
                                  src={safeRendererImageUrl(
                                    draft.giftImageUrl || selectedCatalogGift?.imageUrl
                                  )}
                                  alt=""
                                />
                              ) : (
                                <Icon name="gift" />
                              )}
                              <span>
                                Seleccionado:{' '}
                                <strong>{draft.giftName || selectedCatalogGift?.name}</strong>
                                {selectedCatalogGift
                                  ? ` · ${formatNumber(selectedCatalogGift.coins)} ${selectedCatalogGift.coins === 1 ? 'moneda' : 'monedas'}`
                                  : ''}
                              </span>
                            </>
                          ) : (
                            <span>
                              Seleccionado: <strong>Cualquier regalo</strong> (según mínimo de
                              monedas)
                            </span>
                          )}
                        </div>
                      )}

                      <div
                        class="gift-catalog-grid"
                        role="listbox"
                        aria-label="Catálogo visual de regalos"
                      >
                        {filteredCatalog.length === 0 ? (
                          <div class="gift-catalog-empty">
                            No se encontró ese regalo en el catálogo. Usa «Manual / comodín *» o
                            «Actualizar catálogo».
                          </div>
                        ) : (
                          filteredCatalog.map((gift) => {
                            const isSelected =
                              !draft.manualGiftMode &&
                              ((Boolean(draft.giftId) && String(gift.id) === String(draft.giftId)) ||
                                (!draft.giftId &&
                                  Boolean(draft.giftName) &&
                                  stripCoinSuffix(gift.name) === stripCoinSuffix(draft.giftName)));
                            const existingRule = findRuleForCatalogGift(rules, gift);
                            const imgUrl = safeRendererImageUrl(gift.imageUrl);
                            const showEn =
                              gift.nameEn &&
                              normalizeGiftText(gift.nameEn) !== stripCoinSuffix(gift.name)
                                ? gift.nameEn
                                : '';
                            return (
                              <button
                                key={gift.id}
                                class={`gift-card ${isSelected ? 'is-selected' : ''} ${existingRule ? 'has-rule' : ''}`}
                                role="option"
                                aria-selected={isSelected}
                                type="button"
                                onClick={() => selectCatalogGiftInDraft(gift)}
                              >
                                {imgUrl ? (
                                  <img
                                    class="gift-card-img"
                                    src={imgUrl}
                                    alt=""
                                    loading="lazy"
                                  />
                                ) : (
                                  <span class="gift-card-fallback">
                                    <Icon name="gift" />
                                  </span>
                                )}
                                <span class="gift-card-body">
                                  <strong class="gift-card-name">{gift.name}</strong>
                                  <small class="gift-card-meta">
                                    {formatNumber(gift.coins)}{' '}
                                    {gift.coins === 1 ? 'moneda' : 'monedas'}
                                    {showEn ? ` · ${showEn}` : ''}
                                  </small>
                                </span>
                                {existingRule && (
                                  <span
                                    class="gift-card-badge"
                                    title={`Sonido asignado: ${getSoundDisplayName(existingRule.soundId, customSounds)}`}
                                  >
                                    ♪
                                  </span>
                                )}
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}

                  <label class="field">
                    <span>Evento</span>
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
                      <span>Mínimo de monedas</span>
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
                    <span>Sonido</span>
                    <div class="sound-select-row">
                      <select
                        value={draft.soundId}
                        onChange={(e) => void handleDraftSoundChange(e.currentTarget.value)}
                      >
                        <SoundSelectOptions customSounds={customSounds} />
                      </select>
                      <button
                        class="icon-btn"
                        type="button"
                        title="Probar sonido"
                        aria-label="Probar sonido"
                        onClick={() =>
                          void onPreviewSound(draft.soundId, draft.volumePercent / 100)
                        }
                      >
                        <Icon name="play" />
                      </button>
                    </div>
                  </label>

                  <label class="field">
                    <span class="field-row">
                      Volumen <strong>{draft.volumePercent}%</strong>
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

                  <label class="field">
                    <span>Cooldown (segundos)</span>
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

                  <div class="rule-form-actions span-3">
                    <button class="btn btn-primary btn-small" type="submit">
                      Guardar regla
                    </button>
                    <button
                      class="btn btn-ghost btn-small"
                      type="button"
                      onClick={() => setEditorOpen(false)}
                    >
                      Cancelar
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* Lista de regalos configurados */}
            <div class="section-label">Regalos configurados</div>
            <div class="quick-rules">
              {specificGiftRules.length === 0 ? (
                <div class="gift-quick-empty">
                  Toca cualquier regalo destacado arriba o pulsa <strong>+ Nueva regla</strong> para
                  asignarle un sonido propio.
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
                      class={`quick-rule ${enabled ? '' : 'is-disabled'}`}
                    >
                      <span class="quick-rule-icon gift-rule-thumb">
                        {imgUrl ? (
                          <img src={imgUrl} alt={title} loading="lazy" />
                        ) : (
                          <Icon name="gift" />
                        )}
                      </span>
                      <div class="quick-rule-copy">
                        <strong>{title}</strong>
                        <span>
                          {formatNumber(coins)} {coins === 1 ? 'moneda' : 'monedas'} ·{' '}
                          {getSoundDisplayName(rule.soundId, customSounds)} · {volPct}% vol
                          {rule.cooldownSeconds > 0 ? ` · ${rule.cooldownSeconds}s` : ''}
                        </span>
                      </div>
                      <select
                        aria-label={`Sonido para ${title}`}
                        value={rule.soundId}
                        onChange={(e) =>
                          void handleSpecificRuleSoundChange(rule, e.currentTarget.value)
                        }
                      >
                        <SoundSelectOptions customSounds={customSounds} />
                      </select>
                      <div class="rule-row-actions">
                        <button
                          class="icon-btn"
                          type="button"
                          title={`Escuchar sonido de ${title}`}
                          aria-label={`Escuchar sonido de ${title}`}
                          onClick={() => void onPreviewSound(rule.soundId, rule.volume ?? 1)}
                        >
                          <Icon name="play" />
                        </button>
                        <button
                          class="icon-btn"
                          type="button"
                          title={`Editar opciones de ${title}`}
                          aria-label={`Editar opciones de ${title}`}
                          onClick={() => openEditorForRule(rule)}
                        >
                          <Icon name="edit" />
                        </button>
                        <button
                          class="icon-btn icon-btn-danger"
                          type="button"
                          title={`Eliminar regla de ${title}`}
                          aria-label={`Eliminar regla de ${title}`}
                          onClick={() => void handleSpecificRuleDelete(rule)}
                        >
                          <Icon name="trash" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Eventos generales y reglas adicionales */}
            <div class="section-label mt-4">Eventos generales</div>
            <div class="quick-rules">
              {QUICK_RULES.map((item) => {
                const rule = findGeneralRule(rules, item.type);
                const soundId = rule?.soundId || item.soundId;
                const enabled = rule ? rule.enabled !== false : true;
                return (
                  <div key={item.type} class={`quick-rule ${enabled ? '' : 'is-disabled'}`}>
                    <span class="quick-rule-icon">
                      <Icon name={item.icon} />
                    </span>
                    <div class="quick-rule-copy">
                      <strong>{item.label}</strong>
                      <span>
                        {item.description} · {getSoundDisplayName(soundId, customSounds)}
                      </span>
                    </div>
                    <select
                      aria-label={`Sonido para ${item.label}`}
                      value={soundId}
                      onChange={(e) =>
                        void handleQuickRuleSoundChange(item, rule, e.currentTarget.value)
                      }
                    >
                      <SoundSelectOptions customSounds={customSounds} />
                    </select>
                    <div class="rule-row-actions">
                      <button
                        class="icon-btn"
                        type="button"
                        title={`Escuchar sonido de ${item.label}`}
                        aria-label={`Escuchar sonido de ${item.label}`}
                        onClick={() => void onPreviewSound(soundId, rule?.volume ?? 1)}
                      >
                        <Icon name="play" />
                      </button>
                      {rule && (
                        <button
                          class="icon-btn"
                          type="button"
                          title={`Editar ${item.label}`}
                          aria-label={`Editar ${item.label}`}
                          onClick={() => openEditorForRule(rule)}
                        >
                          <Icon name="edit" />
                        </button>
                      )}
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
                  <div key={rule.id} class={`quick-rule ${enabled ? '' : 'is-disabled'}`}>
                    <span class="quick-rule-icon">
                      <Icon name={EVENT_ICON_MAP[rule.eventType] || 'music'} />
                    </span>
                    <div class="quick-rule-copy">
                      <strong>{label}</strong>
                      <span>
                        {getSoundDisplayName(rule.soundId, customSounds)} ·{' '}
                        {Math.round((rule.volume ?? 1) * 100)}% vol
                        {rule.cooldownSeconds > 0 ? ` · ${rule.cooldownSeconds}s` : ''}
                      </span>
                    </div>
                    <select
                      aria-label={`Sonido para ${label}`}
                      value={rule.soundId}
                      onChange={(e) =>
                        void handleSpecificRuleSoundChange(rule, e.currentTarget.value)
                      }
                    >
                      <SoundSelectOptions customSounds={customSounds} />
                    </select>
                    <div class="rule-row-actions">
                      <button
                        class="icon-btn"
                        type="button"
                        title={`Escuchar sonido de ${label}`}
                        aria-label={`Escuchar sonido de ${label}`}
                        onClick={() => void onPreviewSound(rule.soundId, rule.volume ?? 1)}
                      >
                        <Icon name="play" />
                      </button>
                      <button
                        class="icon-btn"
                        type="button"
                        title={`Editar ${label}`}
                        aria-label={`Editar ${label}`}
                        onClick={() => openEditorForRule(rule)}
                      >
                        <Icon name="edit" />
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
                        <Icon name="trash" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <label class="toggle-row mt-3">
              <span class="toggle-copy">
                <strong>Repetir el sonido en cada combo</strong>
                <small>
                  Si envían 10 rosas seguidas, suena 10 veces de forma secuencial.
                </small>
              </span>
              <span class="switch">
                <input
                  type="checkbox"
                  checked={state.soundsPlayEveryStreak !== false}
                  onChange={(e) => void onToggleStreakRepeat(e.currentTarget.checked)}
                />
                <span />
              </span>
            </label>
          </div>

          <footer class="card-foot">
            <button
              class="btn btn-ghost btn-small"
              type="button"
              onClick={onOpenSoundsLibrary}
            >
              Biblioteca de sonidos
            </button>
            <button
              class="btn btn-secondary btn-small"
              type="button"
              onClick={() => void onImportSound()}
            >
              <Icon name="upload" />
              Añadir sonido
            </button>
          </footer>
        </section>

        {/* Columna derecha: Actividad en vivo */}
        <section class="card card-activity">
          <header class="card-head">
            <div class="card-title-group">
              <div class="card-icon-badge">
                <Icon name="bolt" />
              </div>
              <div>
                <h2>Actividad en vivo</h2>
                <p>Historial de eventos en directo.</p>
              </div>
            </div>
            <button
              class="btn btn-tiny btn-ghost"
              type="button"
              aria-expanded={testToolsOpen}
              aria-controls="activityTestToolbar"
              onClick={() => setTestToolsOpen((prev) => !prev)}
            >
              <Icon name="play" />
              Probar
            </button>
          </header>

          {testToolsOpen && (
            <div
              id="activityTestToolbar"
              class="test-toolbar"
              role="group"
              aria-label="Enviar evento de prueba"
            >
              <span class="test-label">Probar:</span>
              {(['gift', 'follow', 'share', 'like', 'chat'] as const).map((type) => (
                <button
                  key={type}
                  class="btn btn-tiny btn-ghost"
                  type="button"
                  onClick={() => void onTestEvent(type)}
                >
                  {EVENT_LABELS[type]}
                </button>
              ))}
            </div>
          )}

          <div class="card-body card-scrollable">
            {state.activity.length === 0 ? (
              <div class="empty-state">
                <strong>Todavía no hay eventos</strong>
                <span>
                  Cuando inicies tu directo verás aquí cada regalo, follow y mensaje en tiempo real.
                </span>
              </div>
            ) : (
              <div class="activity-list">
                {state.activity.map((item) => {
                  const safeImg = safeRendererImageUrl(item.giftImageUrl);
                  return (
                    <div key={item.id} class={`activity-row ${item.test ? 'is-test' : ''}`}>
                      <span class="activity-icon">
                        {safeImg ? (
                          <img class="activity-gift-img" src={safeImg} alt="" loading="lazy" />
                        ) : (
                          <Icon name={EVENT_ICON_MAP[item.type] || 'music'} />
                        )}
                      </span>
                      <span class="activity-user">{item.displayName || item.username}</span>
                      <span class="activity-detail">
                        <ActivityDetail item={item} />
                        {item.test && <em> (prueba)</em>}
                      </span>
                      <span class="activity-coins">
                        {item.coins > 0
                          ? `${formatNumber(item.coins)} ${item.coins === 1 ? 'moneda' : 'monedas'}`
                          : '—'}
                      </span>
                      {item.played && item.soundName && (
                        <span class="activity-sound">{item.soundName}</span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
