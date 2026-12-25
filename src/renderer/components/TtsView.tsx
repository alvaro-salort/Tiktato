import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type {
  AppState,
  FishCategory,
  FishFavoriteVoice,
  FishListVoicesQuery,
  FishListVoicesResult,
  FishSynthesizeRequest,
  FishSynthesizeResult,
  FishVoice,
  TtsConfig
} from '../../shared/types';
import type { TtsQueueState } from '../../shared/tts-engine';
import { clampNumber, formatNumber } from '../../shared/utils';
import {
  FISH_CATEGORY_LABELS,
  FISH_CATEGORY_TABS,
  favoritesToFishVoices,
  fishAvatarClass,
  fishInitials,
  getResolvedTtsProvider,
  getResolvedVoiceId,
  isFishVoiceFavorited,
  parseFishReferenceInput,
  toggleFishFavorite
} from '../lib/helpers';
import { Icon } from './Icons';

export interface FishKeyStatusState {
  status: 'idle' | 'testing' | 'valid' | 'invalid';
  message: string;
  credit: string | number | null;
}

export interface TtsViewProps {
  state: AppState;
  queueState: TtsQueueState;
  fishKeyStatus: FishKeyStatusState;
  onUpdateTts: (patch: Partial<TtsConfig>, toastMessage?: string) => Promise<boolean>;
  onSaveFishKey: (apiKey: string) => Promise<boolean>;
  onTestFishKey: (apiKey?: string) => Promise<boolean>;
  onClearFishCache: () => Promise<boolean>;
  onListFishVoices: (query: FishListVoicesQuery) => Promise<FishListVoicesResult>;
  onSynthesizeFish: (req: FishSynthesizeRequest) => Promise<FishSynthesizeResult>;
  onOpenSettingsForFish: () => void;
  onTestTts: () => Promise<void>;
  onSkipTts: () => void;
  onToggleMuteTts: () => void;
  onShowToast: (message: string, kind?: 'info' | 'error') => void;
}

interface SystemVoiceOption {
  value: string;
  label: string;
  lang: string;
}

function readSystemVoices(): SystemVoiceOption[] {
  if (typeof window === 'undefined' || !window.speechSynthesis) return [];
  const voices = window.speechSynthesis.getVoices() || [];
  return voices.map((v) => ({
    value: `local:${v.name}`,
    label: v.lang ? `${v.name} (${v.lang})` : v.name,
    lang: v.lang || 'es-ES'
  }));
}

export function getFishKeyBadgeMeta(
  hasKey: boolean,
  fishKeyStatus: FishKeyStatusState
): { text: string; className: string; title: string } {
  if (fishKeyStatus.status === 'testing') {
    return { text: 'Probando…', className: 'status-tag', title: '' };
  }
  if (fishKeyStatus.status === 'valid') {
    return {
      text: 'Conexión verificada',
      className: 'status-tag is-ok',
      title:
        fishKeyStatus.credit !== null && fishKeyStatus.credit !== undefined
          ? `Crédito disponible: ${fishKeyStatus.credit}`
          : ''
    };
  }
  if (fishKeyStatus.status === 'invalid') {
    return {
      text: 'Clave inválida',
      className: 'status-tag is-error',
      title: fishKeyStatus.message || ''
    };
  }
  if (hasKey) {
    return { text: 'API Key guardada', className: 'status-tag is-ok', title: '' };
  }
  return { text: 'Sin API Key', className: 'status-tag', title: '' };
}

export function getTtsQueueChipMeta(
  queueState: TtsQueueState,
  tts: TtsConfig | undefined
): { text: string; className: string } {
  if (queueState.isMuted) {
    return { text: 'Silenciado', className: 'status-tag is-warn' };
  }
  if (queueState.speaking) {
    return {
      text:
        queueState.queueLength > 0 ? `Hablando (+${queueState.queueLength})` : 'Hablando',
      className: 'status-tag is-live'
    };
  }
  if (queueState.queueLength > 0) {
    return { text: `${queueState.queueLength} en cola`, className: 'status-tag' };
  }
  if (tts?.chatEnabled || tts?.giftsEnabled) {
    return { text: 'Listo', className: 'status-tag' };
  }
  return { text: 'Inactivo', className: 'status-tag' };
}

function countEnabledRoles(tts: TtsConfig | undefined): number {
  if (!tts?.filterChatByRole) return 0;
  let total = 0;
  if (tts.allowModerators !== false) total += 1;
  if (tts.allowSubscribers !== false) total += 1;
  if (tts.allowHighlighted !== false) total += 1;
  if (tts.allowFriends) total += 1;
  if (tts.allowFollowers) total += 1;
  if (tts.allowGifter) total += 1;
  if (tts.allowMember) total += 1;
  return total;
}

export function TtsView({
  state,
  queueState,
  fishKeyStatus,
  onUpdateTts,
  onSaveFishKey,
  onTestFishKey,
  onClearFishCache,
  onListFishVoices,
  onSynthesizeFish,
  onOpenSettingsForFish,
  onTestTts,
  onSkipTts,
  onToggleMuteTts,
  onShowToast
}: TtsViewProps) {
  const tts = state.tts;
  const activeProvider = getResolvedTtsProvider(tts);
  const currentVoiceId = getResolvedVoiceId(tts);
  const activeFishRef = currentVoiceId.startsWith('fish:') ? currentVoiceId.slice(5) : '';
  const favoriteVoices = tts?.fishFavoriteVoices || [];
  const hasFishApiKey = Boolean(state.hasFishApiKey);
  const encryptionAvailable = state.encryptionAvailable !== false;

  const [systemVoices, setSystemVoices] = useState<SystemVoiceOption[]>(() => readSystemVoices());
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [fishAdvancedOpen, setFishAdvancedOpen] = useState(false);

  const [volumePct, setVolumePct] = useState(Math.round((tts?.volume ?? 0.8) * 100));
  const [duckingPct, setDuckingPct] = useState(Math.round((tts?.duckingLevel ?? 0.25) * 100));
  const [minCoinsDraft, setMinCoinsDraft] = useState(Number(tts?.minCoins ?? 1));
  const [minGifterDraft, setMinGifterDraft] = useState(String(tts?.minGifterLevel ?? 1));
  const [minMemberDraft, setMinMemberDraft] = useState(String(tts?.minMemberLevel ?? 1));

  const [fishKeyInput, setFishKeyInput] = useState('');
  const [showFishKey, setShowFishKey] = useState(false);
  const [manualRefInput, setManualRefInput] = useState('');
  const [fishSearchInput, setFishSearchInput] = useState('');
  const [fishSearchQuery, setFishSearchQuery] = useState('');
  const [fishLanguage, setFishLanguage] = useState('es');
  const [fishCategory, setFishCategory] = useState<FishCategory>('all');
  const [fishVoices, setFishVoices] = useState<FishVoice[]>([]);
  const [fishLoading, setFishLoading] = useState(false);
  const [fishStatusMessage, setFishStatusMessage] = useState('');
  const [previewVoiceId, setPreviewVoiceId] = useState('');
  const [cacheCleanedFeedback, setCacheCleanedFeedback] = useState(false);

  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewVoiceIdRef = useRef('');
  const voicesReqSeqRef = useRef(0);
  const searchDebounceRef = useRef<number | null>(null);

  useEffect(() => {
    setVolumePct(Math.round((tts?.volume ?? 0.8) * 100));
  }, [tts?.volume]);

  useEffect(() => {
    setDuckingPct(Math.round((tts?.duckingLevel ?? 0.25) * 100));
  }, [tts?.duckingLevel]);

  useEffect(() => {
    setMinCoinsDraft(Number(tts?.minCoins ?? 1));
  }, [tts?.minCoins]);

  useEffect(() => {
    setMinGifterDraft(String(tts?.minGifterLevel ?? 1));
  }, [tts?.minGifterLevel]);

  useEffect(() => {
    setMinMemberDraft(String(tts?.minMemberLevel ?? 1));
  }, [tts?.minMemberLevel]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    const refresh = () => setSystemVoices(readSystemVoices());
    refresh();
    window.speechSynthesis.addEventListener?.('voiceschanged', refresh);
    const prevHandler = window.speechSynthesis.onvoiceschanged;
    window.speechSynthesis.onvoiceschanged = refresh;
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', refresh);
      if (window.speechSynthesis.onvoiceschanged === refresh) {
        window.speechSynthesis.onvoiceschanged = prevHandler ?? null;
      }
    };
  }, []);

  const stopPreview = () => {
    if (previewAudioRef.current) {
      try {
        previewAudioRef.current.pause();
        previewAudioRef.current.src = '';
      } catch {
        // Ignored.
      }
      previewAudioRef.current = null;
    }
    previewVoiceIdRef.current = '';
    setPreviewVoiceId('');
  };

  useEffect(() => {
    return () => {
      stopPreview();
      if (searchDebounceRef.current !== null) {
        window.clearTimeout(searchDebounceRef.current);
      }
    };
  }, []);

  const fetchFishVoices = async (query: string, category: FishCategory, language: string) => {
    if (category === 'favorites') return;
    const reqSeq = ++voicesReqSeqRef.current;
    setFishLoading(true);
    try {
      const res = await onListFishVoices({
        query,
        category: category === 'self' ? 'all' : category,
        language,
        selfOnly: category === 'self'
      });
      if (reqSeq !== voicesReqSeqRef.current) return;
      const list = Array.isArray(res?.voices) ? res.voices : [];
      setFishVoices(list);
      if (res?.error) {
        setFishStatusMessage(res.error);
      } else if (res?.warning) {
        setFishStatusMessage(
          list.length > 0 ? `${res.warning} (mostrando voces populares locales).` : res.warning
        );
      } else if (res?.needsApiKey) {
        setFishStatusMessage(
          list.length > 0
            ? 'Mostrando voces de ejemplo. Guarda tu API Key arriba para explorar todo el catálogo.'
            : 'No hay voces locales con esos filtros. Guarda tu API Key arriba para buscar en Fish Audio.'
        );
      } else {
        setFishStatusMessage('');
      }
    } catch (err) {
      if (reqSeq !== voicesReqSeqRef.current) return;
      setFishStatusMessage(
        err instanceof Error ? err.message : 'No se pudieron cargar las voces de Fish Audio.'
      );
    } finally {
      if (reqSeq === voicesReqSeqRef.current) {
        setFishLoading(false);
      }
    }
  };

  useEffect(() => {
    if (activeProvider !== 'fish') return;
    if (fishCategory === 'favorites') return;
    void fetchFishVoices(fishSearchQuery, fishCategory, fishLanguage);
  }, [activeProvider, fishSearchQuery, fishCategory, fishLanguage, hasFishApiKey]);

  const displayedFishVoices = useMemo(() => {
    if (fishCategory === 'favorites') {
      return favoritesToFishVoices(favoriteVoices, fishSearchQuery, fishLanguage);
    }
    return fishVoices;
  }, [fishCategory, favoriteVoices, fishSearchQuery, fishLanguage, fishVoices]);

  const handleToggleFavorite = async (voice: FishFavoriteVoice) => {
    const { favorites, added } = toggleFishFavorite(favoriteVoices, voice);
    await onUpdateTts(
      { fishFavoriteVoices: favorites },
      added ? `«${voice.name}» añadida a Favoritas` : `«${voice.name}» quitada de Favoritas`
    );
  };

  const handlePreviewFishVoice = async (voice: FishVoice) => {
    if (!voice.referenceId) return;
    if (previewVoiceIdRef.current === voice.referenceId) {
      stopPreview();
      return;
    }
    stopPreview();

    const volume = Math.max(0.15, Math.min(1, Number(tts?.volume ?? 0.8)));
    previewVoiceIdRef.current = voice.referenceId;
    setPreviewVoiceId(voice.referenceId);

    const playUrl = (src: string) => {
      if (previewVoiceIdRef.current !== voice.referenceId) return;
      const player = new Audio(src);
      player.volume = volume;
      previewAudioRef.current = player;
      const clear = () => {
        if (previewAudioRef.current === player) {
          previewAudioRef.current = null;
          previewVoiceIdRef.current = '';
          setPreviewVoiceId('');
        }
      };
      player.addEventListener('ended', clear, { once: true });
      player.addEventListener(
        'error',
        () => {
          clear();
          onShowToast('No se pudo reproducir la vista previa de esta voz', 'error');
        },
        { once: true }
      );
      player.play().catch(() => {
        clear();
        onShowToast('No se pudo reproducir el audio de vista previa', 'error');
      });
    };

    if (hasFishApiKey) {
      try {
        const sampleText =
          voice.languages?.includes('en') && !voice.languages?.includes('es')
            ? 'Hello! This is a preview of this Fish Audio voice.'
            : 'Hola, así suena esta voz en TikTato.';
        const res = await onSynthesizeFish({
          text: sampleText,
          referenceId: voice.referenceId,
          model: tts?.fishModel
        });
        if (previewVoiceIdRef.current !== voice.referenceId) return;
        if (res?.ok && (res.audioUrl || res.audioBase64)) {
          const src =
            res.audioUrl ||
            `data:${res.contentType || 'audio/mpeg'};base64,${res.audioBase64}`;
          playUrl(src);
          return;
        }
        if (voice.sampleAudioUrl) {
          if (res?.error) onShowToast(res.error, 'error');
          playUrl(voice.sampleAudioUrl);
          return;
        }
        stopPreview();
        onShowToast(res?.error || 'No se pudo generar la vista previa', 'error');
        return;
      } catch (err) {
        if (previewVoiceIdRef.current !== voice.referenceId) return;
        if (voice.sampleAudioUrl) {
          playUrl(voice.sampleAudioUrl);
          return;
        }
        stopPreview();
        onShowToast(err instanceof Error ? err.message : 'Error al previsualizar voz', 'error');
        return;
      }
    }

    if (voice.sampleAudioUrl) {
      playUrl(voice.sampleAudioUrl);
    } else {
      stopPreview();
      onShowToast('Configura tu API Key de Fish Audio para escuchar esta voz.', 'error');
    }
  };

  const handleSelectProvider = (provider: 'local' | 'fish') => {
    if (provider === activeProvider) return;
    if (provider === 'local') {
      stopPreview();
      void onUpdateTts({
        voiceProvider: 'local',
        voiceLanguage: tts?.voiceLanguage || 'es-ES',
        voiceId: currentVoiceId.startsWith('local:') ? currentVoiceId : 'local'
      });
      return;
    }

    if (activeFishRef) {
      void onUpdateTts({ voiceProvider: 'fish', voiceId: `fish:${activeFishRef}` });
      return;
    }
    const fallbackVoice = favoriteVoices[0] ||
      fishVoices[0] || {
        referenceId: '47d00a02c75f47b7877fe925ab66b5f2',
        name: 'Babidi'
      };
    void onUpdateTts({
      voiceProvider: 'fish',
      voiceId: `fish:${fallbackVoice.referenceId}`,
      fishVoiceName: fallbackVoice.name
    });
  };

  const handleLocalVoiceChange = (val: string) => {
    stopPreview();
    let lang = 'es-ES';
    if (val.startsWith('local:')) {
      const match = systemVoices.find((v) => v.value === val);
      if (match?.lang) lang = match.lang;
    }
    void onUpdateTts({ voiceProvider: 'local', voiceLanguage: lang, voiceId: val || 'local' });
  };

  const handleApplyManualRef = () => {
    const refId = parseFishReferenceInput(manualRefInput);
    if (!refId) {
      onShowToast('Introduce un reference_id o enlace válido de Fish Audio.', 'error');
      return;
    }
    const fromCatalog = fishVoices.find((v) => v.referenceId === refId);
    const fromFavs = favoriteVoices.find((v) => v.referenceId === refId);
    void onUpdateTts(
      {
        voiceProvider: 'fish',
        voiceId: `fish:${refId}`,
        fishVoiceName: fromCatalog?.name || fromFavs?.name || 'Voz personalizada'
      },
      'Voz de Fish Audio aplicada'
    );
    setManualRefInput('');
  };

  const handleSearchInput = (value: string) => {
    setFishSearchInput(value);
    if (searchDebounceRef.current !== null) {
      window.clearTimeout(searchDebounceRef.current);
    }
    searchDebounceRef.current = window.setTimeout(() => {
      searchDebounceRef.current = null;
      setFishSearchQuery(value.trim());
    }, 300);
  };

  const triggerImmediateSearch = () => {
    if (searchDebounceRef.current !== null) {
      window.clearTimeout(searchDebounceRef.current);
      searchDebounceRef.current = null;
    }
    const trimmed = fishSearchInput.trim();
    if (trimmed !== fishSearchQuery) {
      setFishSearchQuery(trimmed);
    } else if (fishCategory !== 'favorites') {
      void fetchFishVoices(trimmed, fishCategory, fishLanguage);
    }
  };

  const handleSaveKeyClick = async () => {
    const raw = fishKeyInput.trim();
    if (!raw) {
      onShowToast('Pega tu API Key de Fish Audio antes de guardar.', 'error');
      return;
    }
    const ok = await onSaveFishKey(raw);
    if (ok) {
      setFishKeyInput('');
      setShowFishKey(false);
    }
  };

  const handleTestKeyClick = async () => {
    const typed = fishKeyInput.trim();
    if (!typed && !hasFishApiKey) {
      onShowToast('Pega tu API Key de Fish Audio para probar la conexión.', 'error');
      return;
    }
    const ok = await onTestFishKey(typed || undefined);
    if (ok && typed) {
      setFishKeyInput('');
      setShowFishKey(false);
    }
  };

  const handleClearCacheClick = async () => {
    const ok = await onClearFishCache();
    if (ok) {
      setCacheCleanedFeedback(true);
      window.setTimeout(() => setCacheCleanedFeedback(false), 1800);
    }
  };

  const queueChip = getTtsQueueChipMeta(queueState, tts);
  const keyBadge = getFishKeyBadgeMeta(hasFishApiKey, fishKeyStatus);
  const duckingEnabled = tts?.ducking !== false;

  const matchedActiveVoice =
    fishVoices.find((v) => v.referenceId === activeFishRef) ||
    favoriteVoices.find((v) => v.referenceId === activeFishRef);
  const selectedFishName =
    tts?.fishVoiceName ||
    matchedActiveVoice?.name ||
    (activeFishRef ? 'Voz personalizada de Fish Audio' : 'Selecciona una voz de Fish Audio');
  const activeVoiceIsFav = isFishVoiceFavorited(favoriteVoices, activeFishRef);

  const localSelectValue = systemVoices.some((v) => v.value === currentVoiceId)
    ? currentVoiceId
    : 'local';

  const advancedSummary = useMemo(() => {
    const parts: string[] = [];
    if (duckingEnabled) parts.push(`Ducking ${duckingPct}%`);
    if (tts?.antiSpam) parts.push('Anti-spam');
    const rolesCount = countEnabledRoles(tts);
    if (rolesCount > 0) parts.push(`${rolesCount} ${rolesCount === 1 ? 'rol' : 'roles'}`);
    if (tts?.readUsername === false) parts.push('Sin usuario');
    return parts.length > 0 ? parts.join(' · ') : 'Valores por defecto';
  }, [duckingEnabled, duckingPct, tts]);

  return (
    <div id="panel-tts" class="tab-panel" role="tabpanel" aria-labelledby="tab-tts">
      <div class="view-head">
        <div class="view-head-left">
          <h1 class="view-title">Voz del chat (TTS)</h1>
          <span class={queueChip.className}>{queueChip.text}</span>
        </div>
        <div class="view-actions">
          <button class="btn btn-ghost btn-sm" type="button" onClick={onSkipTts}>
            Saltar
          </button>
          <button
            class="btn btn-ghost btn-sm"
            type="button"
            onClick={() => {
              stopPreview();
              onToggleMuteTts();
            }}
          >
            {queueState.isMuted ? 'Reanudar voz' : 'Silenciar'}
          </button>
          <button
            class="btn btn-primary btn-sm"
            type="button"
            onClick={() => {
              stopPreview();
              void onTestTts();
            }}
          >
            <Icon name="play" className="icon-sm" />
            Probar voz
          </button>
        </div>
      </div>

      <section class="surface-box" aria-label="Configuración principal de voz">
        <div class="tts-compact-top">
          <label class="setting-row">
            <span class="setting-copy">
              <strong>Leer mensajes del chat</strong>
            </span>
            <span class="switch">
              <input
                id="ttsChatEnabled"
                type="checkbox"
                checked={tts?.chatEnabled !== false}
                onChange={(e) => void onUpdateTts({ chatEnabled: e.currentTarget.checked })}
              />
              <span />
            </span>
          </label>

          <label class="setting-row">
            <span class="setting-copy">
              <strong>Anunciar regalos recibidos</strong>
            </span>
            <span class="switch">
              <input
                id="ttsGiftsEnabled"
                type="checkbox"
                checked={Boolean(tts?.giftsEnabled)}
                onChange={(e) => void onUpdateTts({ giftsEnabled: e.currentTarget.checked })}
              />
              <span />
            </span>
          </label>
        </div>

        <div class="tts-compact-mid">
          <div class="field">
            <span class="field-label">Motor de voz</span>
            <div class="segmented full" role="group" aria-label="Proveedor de voz TTS">
              <button
                class={`seg-btn ${activeProvider === 'local' ? 'is-active' : ''}`}
                type="button"
                aria-pressed={activeProvider === 'local'}
                onClick={() => handleSelectProvider('local')}
              >
                Voz local (Windows)
              </button>
              <button
                class={`seg-btn ${activeProvider === 'fish' ? 'is-active' : ''}`}
                type="button"
                aria-pressed={activeProvider === 'fish'}
                onClick={() => handleSelectProvider('fish')}
              >
                Fish Audio
              </button>
            </div>
          </div>

          <label class="field">
            <span class="field-label">
              <span>Volumen de voz</span>
              <strong>{volumePct}%</strong>
            </span>
            <input
              id="ttsVolume"
              type="range"
              min={0}
              max={100}
              step={5}
              value={volumePct}
              onInput={(e) => setVolumePct(Number(e.currentTarget.value))}
              onChange={(e) =>
                void onUpdateTts({ volume: Number(e.currentTarget.value) / 100 })
              }
            />
          </label>
        </div>

        {activeProvider === 'local' && (
          <div class="tts-local-row">
            <label class="field">
              <span class="field-label">Voz del sistema</span>
              <select
                id="ttsLocalVoiceSelect"
                value={localSelectValue}
                onChange={(e) => handleLocalVoiceChange(e.currentTarget.value)}
              >
                <option value="local">Predeterminada del sistema</option>
                {systemVoices.map((voice) => (
                  <option key={voice.value} value={voice.value}>
                    {voice.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        <button
          type="button"
          class={`disclosure-btn ${advancedOpen ? 'is-open' : ''}`}
          aria-expanded={advancedOpen}
          onClick={() => setAdvancedOpen((prev) => !prev)}
        >
          <span class="disclosure-left">
            <Icon name="chevronRight" className="disclosure-chevron" />
            <span>Opciones avanzadas</span>
          </span>
          <span class="disclosure-summary">{advancedSummary}</span>
        </button>

        {advancedOpen && (
          <div class="disclosure-body">
            <div class="tts-adv-grid">
              <div class="tts-adv-col">
                <label class="setting-row">
                  <span class="setting-copy">
                    <strong>Leer nombre del usuario</strong>
                  </span>
                  <span class="switch">
                    <input
                      id="ttsReadUsername"
                      type="checkbox"
                      checked={tts?.readUsername !== false}
                      onChange={(e) =>
                        void onUpdateTts({ readUsername: e.currentTarget.checked })
                      }
                    />
                    <span />
                  </span>
                </label>

                <div class="slider-row">
                  <span class="field-label">
                    <span>Mínimo de monedas para regalos</span>
                    <strong>{formatNumber(minCoinsDraft)}</strong>
                  </span>
                  <input
                    id="ttsMinCoins"
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={Math.min(100, minCoinsDraft)}
                    onInput={(e) => setMinCoinsDraft(Number(e.currentTarget.value))}
                    onChange={(e) =>
                      void onUpdateTts({ minCoins: Number(e.currentTarget.value) })
                    }
                  />
                </div>

                <label class="setting-row" style={{ borderTop: '1px solid var(--line-subtle)' }}>
                  <span class="setting-copy">
                    <strong>Filtro anti-spam</strong>
                    <small>Omite comandos y acorta risas repetitivas.</small>
                  </span>
                  <span class="switch">
                    <input
                      id="ttsAntiSpam"
                      type="checkbox"
                      checked={Boolean(tts?.antiSpam)}
                      onChange={(e) => void onUpdateTts({ antiSpam: e.currentTarget.checked })}
                    />
                    <span />
                  </span>
                </label>

                <label class="setting-row" style={{ borderTop: '1px solid var(--line-subtle)' }}>
                  <span class="setting-copy">
                    <strong>Repetir voz en cada combo</strong>
                  </span>
                  <span class="switch">
                    <input
                      id="ttsPlayEveryStreak"
                      type="checkbox"
                      checked={Boolean(tts?.playEveryStreak)}
                      onChange={(e) =>
                        void onUpdateTts({ playEveryStreak: e.currentTarget.checked })
                      }
                    />
                    <span />
                  </span>
                </label>
              </div>

              <div class="tts-adv-col">
                <label class="setting-row">
                  <span class="setting-copy">
                    <strong>Atenuar alertas al hablar (Ducking)</strong>
                    <small>Baja el audio de alertas mientras suena la voz.</small>
                  </span>
                  <span class="switch">
                    <input
                      id="ttsDucking"
                      type="checkbox"
                      checked={duckingEnabled}
                      onChange={(e) => void onUpdateTts({ ducking: e.currentTarget.checked })}
                    />
                    <span />
                  </span>
                </label>

                <div class={`slider-row ${duckingEnabled ? '' : 'is-dimmed'}`}>
                  <span class="field-label">
                    <span>Nivel al atenuar</span>
                    <strong>{duckingPct}%</strong>
                  </span>
                  <input
                    id="ttsDuckingLevel"
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    disabled={!duckingEnabled}
                    value={duckingPct}
                    onInput={(e) => setDuckingPct(Number(e.currentTarget.value))}
                    onChange={(e) =>
                      void onUpdateTts({ duckingLevel: Number(e.currentTarget.value) / 100 })
                    }
                  />
                </div>

                <label class="setting-row" style={{ borderTop: '1px solid var(--line-subtle)' }}>
                  <span class="setting-copy">
                    <strong>Filtrar chat por rol</strong>
                  </span>
                  <span class="switch">
                    <input
                      id="ttsFilterChatByRole"
                      type="checkbox"
                      checked={Boolean(tts?.filterChatByRole)}
                      onChange={(e) =>
                        void onUpdateTts({ filterChatByRole: e.currentTarget.checked })
                      }
                    />
                    <span />
                  </span>
                </label>

                {tts?.filterChatByRole && (
                  <div class="roles-wrap">
                    <label class={`role-pill ${tts.allowModerators !== false ? 'is-active' : ''}`}>
                      <input
                        id="ttsAllowModerators"
                        type="checkbox"
                        checked={tts.allowModerators !== false}
                        onChange={(e) =>
                          void onUpdateTts({ allowModerators: e.currentTarget.checked })
                        }
                      />
                      <span>Moderadores</span>
                    </label>
                    <label class={`role-pill ${tts.allowSubscribers !== false ? 'is-active' : ''}`}>
                      <input
                        id="ttsAllowSubscribers"
                        type="checkbox"
                        checked={tts.allowSubscribers !== false}
                        onChange={(e) =>
                          void onUpdateTts({ allowSubscribers: e.currentTarget.checked })
                        }
                      />
                      <span>Suscriptores</span>
                    </label>
                    <label class={`role-pill ${tts.allowHighlighted !== false ? 'is-active' : ''}`}>
                      <input
                        id="ttsAllowHighlighted"
                        type="checkbox"
                        checked={tts.allowHighlighted !== false}
                        onChange={(e) =>
                          void onUpdateTts({ allowHighlighted: e.currentTarget.checked })
                        }
                      />
                      <span>Destacados</span>
                    </label>
                    <label class={`role-pill ${tts.allowFriends ? 'is-active' : ''}`}>
                      <input
                        id="ttsAllowFriends"
                        type="checkbox"
                        checked={Boolean(tts.allowFriends)}
                        onChange={(e) =>
                          void onUpdateTts({ allowFriends: e.currentTarget.checked })
                        }
                      />
                      <span>Amigos</span>
                    </label>
                    <label class={`role-pill ${tts.allowFollowers ? 'is-active' : ''}`}>
                      <input
                        id="ttsAllowFollowers"
                        type="checkbox"
                        checked={Boolean(tts.allowFollowers)}
                        onChange={(e) =>
                          void onUpdateTts({ allowFollowers: e.currentTarget.checked })
                        }
                      />
                      <span>Seguidores</span>
                    </label>
                    <label class={`role-pill ${tts.allowGifter ? 'is-active' : ''}`}>
                      <input
                        id="ttsAllowGifter"
                        type="checkbox"
                        checked={Boolean(tts.allowGifter)}
                        onChange={(e) =>
                          void onUpdateTts({ allowGifter: e.currentTarget.checked })
                        }
                      />
                      <span>Donadores</span>
                    </label>
                    <label class="role-level-inline" for="ttsMinGifterLevel">
                      <span>Nivel ≥</span>
                      <input
                        id="ttsMinGifterLevel"
                        type="number"
                        min={1}
                        max={100}
                        value={minGifterDraft}
                        onInput={(e) => setMinGifterDraft(e.currentTarget.value)}
                        onBlur={() => {
                          const val = Math.round(clampNumber(minGifterDraft, 1, 1, 100));
                          setMinGifterDraft(String(val));
                          void onUpdateTts({ minGifterLevel: val });
                        }}
                      />
                    </label>
                    <label class={`role-pill ${tts.allowMember ? 'is-active' : ''}`}>
                      <input
                        id="ttsAllowMember"
                        type="checkbox"
                        checked={Boolean(tts.allowMember)}
                        onChange={(e) =>
                          void onUpdateTts({ allowMember: e.currentTarget.checked })
                        }
                      />
                      <span>Club de fans</span>
                    </label>
                    <label class="role-level-inline" for="ttsMinMemberLevel">
                      <span>Nivel ≥</span>
                      <input
                        id="ttsMinMemberLevel"
                        type="number"
                        min={1}
                        max={100}
                        value={minMemberDraft}
                        onInput={(e) => setMinMemberDraft(e.currentTarget.value)}
                        onBlur={() => {
                          const val = Math.round(clampNumber(minMemberDraft, 1, 1, 100));
                          setMinMemberDraft(String(val));
                          void onUpdateTts({ minMemberLevel: val });
                        }}
                      />
                    </label>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      {activeProvider === 'fish' && (
        <section class="surface-box fish-section" aria-label="Explorador de voces Fish Audio">
          <div class="fish-head">
            <div class="fish-head-left">
              <h3>Fish Audio</h3>
              <span class={keyBadge.className} title={keyBadge.title}>
                {keyBadge.text}
              </span>
            </div>
            <div class="fish-head-right">
              <button
                type="button"
                class={`btn ${fishAdvancedOpen ? 'btn-secondary' : 'btn-ghost'} btn-sm`}
                aria-expanded={fishAdvancedOpen}
                onClick={() => setFishAdvancedOpen((prev) => !prev)}
              >
                <Icon name="sliders" className="icon-sm" />
                Avanzado
              </button>
              {hasFishApiKey && (
                <button
                  class="btn btn-ghost btn-sm"
                  type="button"
                  onClick={onOpenSettingsForFish}
                >
                  Gestionar en Ajustes
                </button>
              )}
            </div>
          </div>

          {!hasFishApiKey && (
            <div class="fish-key-setup">
              <p class="field-hint">
                {encryptionAvailable
                  ? 'Se guarda cifrada en este equipo.'
                  : 'El cifrado del sistema no está disponible; se guardará localmente.'}{' '}
                <a
                  class="fish-ext-link"
                  href="https://fish.audio/app/developers/get-started/"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Obtener API Key <Icon name="external" className="icon-sm" />
                </a>
              </p>
              <div class="fish-key-controls">
                <div class="fish-key-input-wrap">
                  <input
                    id="ttsFishApiKey"
                    type={(showFishKey ? 'text' : 'password') as 'text'}
                    autocomplete="off"
                    placeholder="Pega tu API Key de Fish Audio…"
                    aria-label="API Key de Fish Audio"
                    value={fishKeyInput}
                    onInput={(e) => setFishKeyInput(e.currentTarget.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleSaveKeyClick();
                      }
                    }}
                  />
                  <button
                    class="icon-btn"
                    type="button"
                    title={showFishKey ? 'Ocultar API Key' : 'Mostrar API Key'}
                    aria-label={showFishKey ? 'Ocultar API Key' : 'Mostrar API Key'}
                    onClick={() => setShowFishKey((prev) => !prev)}
                  >
                    <Icon name="eye" className="icon-sm" />
                  </button>
                </div>
                <button
                  class="btn btn-primary btn-sm"
                  type="button"
                  onClick={() => void handleSaveKeyClick()}
                >
                  Guardar clave
                </button>
                <button
                  class="btn btn-secondary btn-sm"
                  type="button"
                  onClick={() => void handleTestKeyClick()}
                >
                  Probar conexión
                </button>
              </div>
            </div>
          )}

          {fishAdvancedOpen && (
            <div class="fish-adv-drawer">
              <div class="fish-adv-row">
                <div class="fish-adv-meta">
                  <span>
                    ID activo: <code class="mono">{activeFishRef || 'ninguno'}</code>
                  </span>
                  <a
                    class="fish-ext-link"
                    href="https://fish.audio/app/developers/get-started/"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Obtener API Key <Icon name="external" className="icon-sm" />
                  </a>
                </div>
                <button
                  class="btn btn-ghost btn-sm"
                  type="button"
                  disabled={cacheCleanedFeedback}
                  onClick={() => void handleClearCacheClick()}
                >
                  {cacheCleanedFeedback ? 'Caché limpia' : 'Limpiar caché'}
                </button>
              </div>

              <div class="fish-manual-row">
                <input
                  id="ttsFishReferenceId"
                  type="text"
                  autocomplete="off"
                  maxLength={140}
                  placeholder="reference_id o enlace fish.audio/m/…"
                  aria-label="Pegar reference_id o URL de voz de Fish Audio"
                  value={manualRefInput}
                  onInput={(e) => setManualRefInput(e.currentTarget.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleApplyManualRef();
                    }
                  }}
                />
                <button
                  class="btn btn-secondary btn-sm"
                  type="button"
                  onClick={handleApplyManualRef}
                >
                  Aplicar ID
                </button>
              </div>
            </div>
          )}

          <div class="fish-body">
            <div class="fish-active-bar">
              <div class="fish-active-left">
                <span
                  class={`fish-avatar ${activeFishRef ? fishAvatarClass(selectedFishName) : ''}`}
                  aria-hidden="true"
                >
                  {activeFishRef ? fishInitials(selectedFishName) : 'FA'}
                </span>
                <div class="fish-active-copy">
                  <strong>{selectedFishName}</strong>
                  <small>Voz activa</small>
                </div>
              </div>
              {activeFishRef && (
                <button
                  class={`icon-btn bordered ${activeVoiceIsFav ? 'is-fav' : ''}`}
                  type="button"
                  aria-pressed={activeVoiceIsFav}
                  title={
                    activeVoiceIsFav
                      ? `Quitar «${selectedFishName}» de Favoritas`
                      : `Guardar «${selectedFishName}» en Favoritas`
                  }
                  aria-label={
                    activeVoiceIsFav
                      ? `Quitar ${selectedFishName} de favoritas`
                      : `Guardar ${selectedFishName} en favoritas`
                  }
                  onClick={() =>
                    void handleToggleFavorite({
                      referenceId: activeFishRef,
                      name: selectedFishName,
                      category:
                        matchedActiveVoice && 'category' in matchedActiveVoice
                          ? matchedActiveVoice.category
                          : undefined,
                      languages:
                        matchedActiveVoice && 'languages' in matchedActiveVoice
                          ? matchedActiveVoice.languages
                          : undefined,
                      description:
                        matchedActiveVoice && 'description' in matchedActiveVoice
                          ? matchedActiveVoice.description
                          : undefined,
                      sampleAudioUrl:
                        matchedActiveVoice && 'sampleAudioUrl' in matchedActiveVoice
                          ? matchedActiveVoice.sampleAudioUrl
                          : undefined
                    })
                  }
                >
                  <Icon name={activeVoiceIsFav ? 'starFilled' : 'star'} className="icon-sm" />
                </button>
              )}
            </div>

            <div class="fish-toolbar">
              <div class="search-field">
                <Icon name="search" className="icon-sm" />
                <input
                  id="ttsFishSearch"
                  type="search"
                  autocomplete="off"
                  placeholder="Buscar voces, personajes o celebridades"
                  aria-label="Buscar voces en Fish Audio"
                  value={fishSearchInput}
                  onInput={(e) => handleSearchInput(e.currentTarget.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      triggerImmediateSearch();
                    }
                  }}
                />
              </div>
              <select
                id="ttsFishLangFilter"
                class="fish-lang"
                aria-label="Filtrar idioma de voces Fish Audio"
                value={fishLanguage}
                onChange={(e) => setFishLanguage(e.currentTarget.value)}
              >
                <option value="es">Español (es)</option>
                <option value="">Todos los idiomas</option>
              </select>
            </div>

            <div
              class="fish-cats"
              role="group"
              aria-label="Categorías de voces Fish Audio"
            >
              {FISH_CATEGORY_TABS.map((cat) => {
                const isActive = fishCategory === cat.id;
                const countSuffix =
                  cat.id === 'favorites' ? ` (${favoriteVoices.length})` : '';
                return (
                  <button
                    key={cat.id}
                    class={`cat-pill ${isActive ? 'is-active' : ''}`}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => setFishCategory(cat.id)}
                  >
                    {cat.id === 'favorites' && <Icon name="star" />}
                    <span>
                      {cat.label}
                      {countSuffix}
                    </span>
                  </button>
                );
              })}
            </div>

            {fishCategory !== 'favorites' && fishLoading && displayedFishVoices.length === 0 && (
              <div class="fish-voices-status">Buscando voces en Fish Audio…</div>
            )}

            {fishCategory !== 'favorites' && fishStatusMessage && (
              <div class="fish-voices-status">{fishStatusMessage}</div>
            )}

            {displayedFishVoices.length === 0 && (!fishLoading || fishCategory === 'favorites') ? (
              <div class="fish-voices-status">
                {fishCategory === 'favorites'
                  ? favoriteVoices.length === 0
                    ? 'Todavía no tienes voces favoritas. Pulsa la estrella en cualquier voz para guardarla aquí.'
                    : 'Ninguna de tus voces favoritas coincide con el filtro actual.'
                  : fishCategory === 'self' && !hasFishApiKey
                    ? 'Guarda tu API Key de Fish Audio para listar tus propias voces.'
                    : 'No se encontraron voces con esos filtros. Puedes pegar un reference_id en Avanzado.'}
              </div>
            ) : (
              <div
                class="voices-grid"
                role="listbox"
                aria-label="Catálogo de voces de Fish Audio"
              >
                {displayedFishVoices.map((voice) => {
                  const isSelected = activeFishRef === voice.referenceId;
                  const isPreviewing = previewVoiceId === voice.referenceId;
                  const isFav = isFishVoiceFavorited(favoriteVoices, voice.referenceId);
                  const catLabel =
                    FISH_CATEGORY_LABELS[voice.category] || voice.category || 'Voz';
                  const langs =
                    Array.isArray(voice.languages) && voice.languages.length > 0
                      ? voice.languages
                          .slice(0, 3)
                          .map((l) => l.toUpperCase())
                          .join(' · ')
                      : '';
                  const showLang = Boolean(langs && !(fishLanguage === 'es' && langs === 'ES'));
                  return (
                    <article
                      key={voice.referenceId}
                      class={`voice-card ${isSelected ? 'is-selected' : ''}`}
                    >
                      <div class="voice-head">
                        <span
                          class={`fish-avatar ${fishAvatarClass(voice.name)}`}
                          aria-hidden="true"
                        >
                          {fishInitials(voice.name)}
                        </span>
                        <div class="voice-meta">
                          <strong title={voice.name}>{voice.name}</strong>
                          <div class="voice-tags">
                            {voice.recommended && (
                              <span class="voice-tag is-rec">Recomendada</span>
                            )}
                            <span class="voice-tag">{catLabel}</span>
                            {showLang && <span class="voice-tag">{langs}</span>}
                          </div>
                        </div>
                        <button
                          class={`icon-btn bordered ${isFav ? 'is-fav' : ''}`}
                          type="button"
                          aria-pressed={isFav}
                          title={
                            isFav
                              ? `Quitar «${voice.name}» de Favoritas`
                              : `Guardar «${voice.name}» en Favoritas`
                          }
                          aria-label={
                            isFav
                              ? `Quitar ${voice.name} de favoritas`
                              : `Añadir ${voice.name} a favoritas`
                          }
                          onClick={() =>
                            void handleToggleFavorite({
                              referenceId: voice.referenceId,
                              name: voice.name,
                              category: voice.category,
                              languages: voice.languages,
                              description: voice.description,
                              sampleAudioUrl: voice.sampleAudioUrl
                            })
                          }
                        >
                          <Icon name={isFav ? 'starFilled' : 'star'} className="icon-sm" />
                        </button>
                      </div>

                      {voice.description && <p class="voice-desc">{voice.description}</p>}

                      <div class="voice-foot">
                        <button
                          class="btn btn-ghost btn-sm"
                          type="button"
                          onClick={() => void handlePreviewFishVoice(voice)}
                        >
                          <Icon name={isPreviewing ? 'stop' : 'play'} className="icon-sm" />
                          {isPreviewing ? 'Detener' : 'Escuchar'}
                        </button>
                        <button
                          class={`btn ${isSelected ? 'btn-primary' : 'btn-secondary'} btn-sm`}
                          type="button"
                          onClick={() =>
                            void onUpdateTts(
                              {
                                voiceProvider: 'fish',
                                voiceId: `fish:${voice.referenceId}`,
                                fishVoiceName: voice.name
                              },
                              `Voz seleccionada: ${voice.name}`
                            )
                          }
                        >
                          {isSelected ? (
                            <>
                              <Icon name="check" className="icon-sm" />
                              Activa
                            </>
                          ) : (
                            'Seleccionar'
                          )}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
