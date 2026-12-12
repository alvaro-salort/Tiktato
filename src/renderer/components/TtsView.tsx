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
    return { text: 'PROBANDO…', className: 'chip', title: '' };
  }
  if (fishKeyStatus.status === 'valid') {
    return {
      text: 'CONEXIÓN VERIFICADA',
      className: 'chip is-ok',
      title:
        fishKeyStatus.credit !== null && fishKeyStatus.credit !== undefined
          ? `Crédito disponible: ${fishKeyStatus.credit}`
          : ''
    };
  }
  if (fishKeyStatus.status === 'invalid') {
    return {
      text: 'CLAVE INVÁLIDA',
      className: 'chip is-error',
      title: fishKeyStatus.message || ''
    };
  }
  if (hasKey) {
    return { text: 'API KEY GUARDADA', className: 'chip is-ok', title: '' };
  }
  return { text: 'SIN API KEY', className: 'chip', title: '' };
}

export function getTtsQueueChipMeta(
  queueState: TtsQueueState,
  tts: TtsConfig | undefined
): { text: string; className: string } {
  if (queueState.isMuted) {
    return { text: 'SILENCIADO', className: 'chip is-warn' };
  }
  if (queueState.speaking) {
    return {
      text:
        queueState.queueLength > 0
          ? `HABLANDO (+${queueState.queueLength})`
          : 'HABLANDO',
      className: 'chip is-speaking'
    };
  }
  if (queueState.queueLength > 0) {
    return { text: `${queueState.queueLength} EN COLA`, className: 'chip' };
  }
  if (tts?.chatEnabled || tts?.giftsEnabled) {
    return { text: 'LISTO', className: 'chip is-ok' };
  }
  return { text: 'INACTIVO', className: 'chip' };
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

  // Local system voices
  const [systemVoices, setSystemVoices] = useState<SystemVoiceOption[]>(() => readSystemVoices());

  // Slider live drafts for smooth dragging
  const [volumePct, setVolumePct] = useState(Math.round((tts?.volume ?? 0.8) * 100));
  const [duckingPct, setDuckingPct] = useState(Math.round((tts?.duckingLevel ?? 0.25) * 100));
  const [minCoinsDraft, setMinCoinsDraft] = useState(Number(tts?.minCoins ?? 1));
  const [minGifterDraft, setMinGifterDraft] = useState(String(tts?.minGifterLevel ?? 1));
  const [minMemberDraft, setMinMemberDraft] = useState(String(tts?.minMemberLevel ?? 1));

  // Fish Audio state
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

  // Listen to browser speechSynthesis voice list updates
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

  // Load Fish voices whenever activeProvider === 'fish' and filters or API key change (except 'favorites' which is instant & offline!)
  const fetchFishVoices = async (
    query: string,
    category: FishCategory,
    language: string
  ) => {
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
            ? 'Mostrando voces populares de ejemplo. Guarda tu API Key gratuita arriba para explorar todo el catálogo de Fish Audio.'
            : 'No hay voces locales con esos filtros. Guarda tu API Key gratuita arriba para buscar en todo el catálogo de Fish Audio.'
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

  // Visible Fish voices list (offline-instant for 'favorites')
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
        onShowToast(
          err instanceof Error ? err.message : 'Error al previsualizar voz',
          'error'
        );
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
    const fallbackVoice = favoriteVoices[0] || fishVoices[0] || {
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

  return (
    <div id="panel-tts" class="tab-panel" role="tabpanel" aria-labelledby="tab-tts">
      <section class="card card-tts-main">
        <header class="card-head">
          <div class="card-title-group">
            <div class="card-icon-badge">
              <Icon name="volume" />
            </div>
            <div>
              <h2>Voz del chat (Texto a voz TTS)</h2>
              <p>Lee comentarios y regalos en directo con voz local o Fish Audio.</p>
            </div>
          </div>
          <span class={queueChip.className}>{queueChip.text}</span>
        </header>

        <div class="card-body tts-body-layout">
          {/* Columna izquierda: Activación + Proveedor + Volumen */}
          <div class="tts-left-col">
            <div class="section-label">Activación de voz</div>
            <div class="toggle-list-compact">
              <label class="toggle-row">
                <span class="toggle-copy">
                  <strong>Leer mensajes del chat</strong>
                  <small>Lee en voz alta cada comentario nuevo de tus espectadores.</small>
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

              <label class="toggle-row">
                <span class="toggle-copy">
                  <strong>Leer nombre del usuario</strong>
                  <small>Menciona quién escribió antes de leer su comentario.</small>
                </span>
                <span class="switch">
                  <input
                    id="ttsReadUsername"
                    type="checkbox"
                    checked={tts?.readUsername !== false}
                    onChange={(e) => void onUpdateTts({ readUsername: e.currentTarget.checked })}
                  />
                  <span />
                </span>
              </label>

              <label class="toggle-row">
                <span class="toggle-copy">
                  <strong>Anunciar regalos recibidos</strong>
                  <small>Dice en voz alta quién envió el regalo y la cantidad.</small>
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

              <div class="field mt-2">
                <span class="field-row">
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
                  onChange={(e) => void onUpdateTts({ minCoins: Number(e.currentTarget.value) })}
                />
              </div>
            </div>

            <div class="section-label mt-4">Proveedor y volumen</div>
            <div class="field-compact-stack">
              <div class="field">
                <span>Proveedor TTS</span>
                <div class="tts-provider-tabs" role="group" aria-label="Proveedor de voz TTS">
                  <button
                    class={`tts-provider-pill ${activeProvider === 'local' ? 'is-active' : ''}`}
                    type="button"
                    aria-pressed={activeProvider === 'local'}
                    onClick={() => handleSelectProvider('local')}
                  >
                    Voz local (Windows)
                  </button>
                  <button
                    class={`tts-provider-pill ${activeProvider === 'fish' ? 'is-active' : ''}`}
                    type="button"
                    aria-pressed={activeProvider === 'fish'}
                    onClick={() => handleSelectProvider('fish')}
                  >
                    Fish Audio (API Key propia)
                  </button>
                </div>
              </div>

              {activeProvider === 'local' && (
                <label class="field">
                  <span>Voz del sistema</span>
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
              )}

              <label class="field">
                <span class="field-row">
                  Volumen de voz <strong>{volumePct}%</strong>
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
          </div>

          {/* Columna derecha: Ducking (único lugar) + Filtros y roles */}
          <div class="tts-right-col">
            <div class="section-label">Atenuación (Ducking) y filtros</div>
            <div class="toggle-list-compact">
              <label class="toggle-row">
                <span class="toggle-copy">
                  <strong>Atenuar alertas al hablar</strong>
                  <small>
                    Baja el volumen de las alertas en OBS, TikTok LIVE Studio y este panel mientras
                    suena la voz.
                  </small>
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

              <label class={`field mt-1 ${duckingEnabled ? '' : 'is-dimmed'}`}>
                <span class="field-row">
                  Volumen al atenuar <strong>{duckingPct}%</strong>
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
              </label>

              <label class="toggle-row">
                <span class="toggle-copy">
                  <strong>Filtro anti-spam</strong>
                  <small>Omite comandos y acorta risas o palabras repetitivas.</small>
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

              <label class="toggle-row">
                <span class="toggle-copy">
                  <strong>Repetir voz en cada combo</strong>
                  <small>Vuelve a anunciar regalos intermedios dentro de una racha.</small>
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

              <label class="toggle-row">
                <span class="toggle-copy">
                  <strong>Filtrar chat por tipo de espectador</strong>
                  <small>Solo lee mensajes de los roles activados abajo.</small>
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
            </div>

            {tts?.filterChatByRole && (
              <div class="role-filters-grid mt-2">
                <label class="checkbox-pill">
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
                <label class="checkbox-pill">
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
                <label class="checkbox-pill">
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
                <label class="checkbox-pill">
                  <input
                    id="ttsAllowFriends"
                    type="checkbox"
                    checked={Boolean(tts.allowFriends)}
                    onChange={(e) => void onUpdateTts({ allowFriends: e.currentTarget.checked })}
                  />
                  <span>Amigos</span>
                </label>
                <label class="checkbox-pill">
                  <input
                    id="ttsAllowFollowers"
                    type="checkbox"
                    checked={Boolean(tts.allowFollowers)}
                    onChange={(e) => void onUpdateTts({ allowFollowers: e.currentTarget.checked })}
                  />
                  <span>Seguidores</span>
                </label>

                <div class="role-filter-row">
                  <label class="checkbox-pill" for="ttsAllowGifter">
                    <input
                      id="ttsAllowGifter"
                      type="checkbox"
                      checked={Boolean(tts.allowGifter)}
                      onChange={(e) => void onUpdateTts({ allowGifter: e.currentTarget.checked })}
                    />
                    <span>Donadores</span>
                  </label>
                  <label class="role-level-subfield" for="ttsMinGifterLevel">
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
                </div>

                <div class="role-filter-row">
                  <label class="checkbox-pill" for="ttsAllowMember">
                    <input
                      id="ttsAllowMember"
                      type="checkbox"
                      checked={Boolean(tts.allowMember)}
                      onChange={(e) => void onUpdateTts({ allowMember: e.currentTarget.checked })}
                    />
                    <span>Club de fans</span>
                  </label>
                  <label class="role-level-subfield" for="ttsMinMemberLevel">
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
              </div>
            )}
          </div>

          {/* Panel Fish Audio completo */}
          {activeProvider === 'fish' && (
            <section class="fish-config-section" aria-label="Configuración y catálogo Fish Audio">
              <div class="fish-header-row">
                <div class="fish-title-wrap">
                  <div class="section-label">Fish Audio · API Key propia</div>
                  <p class="field-hint">
                    Usa tu propia clave de Fish Audio para voces de personajes y clones.{' '}
                    {encryptionAvailable
                      ? 'Se guarda cifrada en tu equipo y nunca se expone al overlay.'
                      : 'Nota: el cifrado del sistema no está disponible; la clave se guardará localmente en este equipo.'}{' '}
                    <a
                      class="fish-key-link"
                      href="https://fish.audio/app/developers/get-started/"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Obtener API Key gratuita ↗
                    </a>
                  </p>
                </div>
                <div class="fish-header-actions">
                  <span class={keyBadge.className} title={keyBadge.title}>
                    {keyBadge.text}
                  </span>
                  <button
                    class="btn btn-tiny btn-ghost"
                    type="button"
                    disabled={cacheCleanedFeedback}
                    onClick={() => void handleClearCacheClick()}
                  >
                    {cacheCleanedFeedback ? 'Caché limpia' : 'Limpiar caché'}
                  </button>
                </div>
              </div>

              {/* API key input solo cuando NO hay clave guardada */}
              {!hasFishApiKey ? (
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
                      <Icon name="eye" />
                    </button>
                  </div>
                  <button
                    class="btn btn-primary btn-small"
                    type="button"
                    onClick={() => void handleSaveKeyClick()}
                  >
                    Guardar clave
                  </button>
                  <button
                    class="btn btn-secondary btn-small"
                    type="button"
                    onClick={() => void handleTestKeyClick()}
                  >
                    Probar conexión
                  </button>
                </div>
              ) : (
                <div class="fish-configured-banner">
                  <span>
                    Fish Audio activo · Puedes cambiar, probar o eliminar tu API Key desde Ajustes.
                  </span>
                  <button
                    class="btn btn-ghost btn-small"
                    type="button"
                    onClick={onOpenSettingsForFish}
                  >
                    Gestionar en Ajustes
                  </button>
                </div>
              )}

              {/* Barra de voz activa + favorito + reference_id manual */}
              <div class="fish-selected-bar">
                <div class="fish-selected-info">
                  <span
                    class={`fish-avatar ${activeFishRef ? fishAvatarClass(selectedFishName) : ''}`}
                    aria-hidden="true"
                  >
                    {activeFishRef ? fishInitials(selectedFishName) : 'FA'}
                  </span>
                  <div class="fish-selected-copy">
                    <strong>{selectedFishName}</strong>
                    <small>
                      {activeFishRef
                        ? `reference_id: ${activeFishRef}`
                        : 'Sin reference_id activo'}
                    </small>
                  </div>
                  {activeFishRef && (
                    <button
                      class={`fish-fav-btn ${activeVoiceIsFav ? 'is-favorited' : ''}`}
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
                      {activeVoiceIsFav ? '★' : '☆'}
                    </button>
                  )}
                </div>

                <div class="fish-manual-ref-group">
                  <input
                    id="ttsFishReferenceId"
                    type="text"
                    autocomplete="off"
                    maxLength={140}
                    placeholder="Pegar reference_id o enlace fish.audio/m/…"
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
                    class="btn btn-ghost btn-small"
                    type="button"
                    onClick={handleApplyManualRef}
                  >
                    Usar ID
                  </button>
                </div>
              </div>

              {/* Barra de búsqueda + idioma */}
              <div class="fish-explorer-toolbar">
                <div class="fish-search-wrap">
                  <input
                    id="ttsFishSearch"
                    type="search"
                    autocomplete="off"
                    placeholder="Buscar voces, personajes o celebridades…"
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
                  class="fish-lang-select"
                  aria-label="Filtrar idioma de voces Fish Audio"
                  value={fishLanguage}
                  onChange={(e) => setFishLanguage(e.currentTarget.value)}
                >
                  <option value="es">Español (es)</option>
                  <option value="">Todos los idiomas</option>
                </select>
                <button
                  class="btn btn-secondary btn-small"
                  type="button"
                  onClick={triggerImmediateSearch}
                >
                  Buscar
                </button>
              </div>

              {/* Categorías incluyendo ★ Favoritas */}
              <div
                class="fish-category-tabs"
                role="group"
                aria-label="Categorías de voces Fish Audio"
              >
                {FISH_CATEGORY_TABS.map((cat) => {
                  const isActive = fishCategory === cat.id;
                  const countBadge =
                    cat.id === 'favorites' ? ` (${favoriteVoices.length})` : '';
                  return (
                    <button
                      key={cat.id}
                      class={`fish-cat-pill ${isActive ? 'is-active' : ''} ${cat.id === 'favorites' ? 'is-fav-tab' : ''}`}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => setFishCategory(cat.id)}
                    >
                      {cat.label}
                      {countBadge}
                    </button>
                  );
                })}
              </div>

              {/* Estado / vacío */}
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
                      ? 'Todavía no tienes voces favoritas. Pulsa ☆ en cualquier voz o en tu voz activa para guardarla aquí (disponible incluso sin conexión).'
                      : 'Ninguna de tus voces favoritas coincide con el filtro actual.'
                    : fishCategory === 'self' && !hasFishApiKey
                      ? 'Guarda tu API Key de Fish Audio para listar tus propias voces.'
                      : 'No se encontraron voces con esos filtros. También puedes pegar cualquier reference_id manualmente arriba.'}
                </div>
              ) : (
                <div
                  class="fish-voices-grid"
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
                    return (
                      <article
                        key={voice.referenceId}
                        class={`fish-voice-card ${isSelected ? 'is-selected' : ''}`}
                      >
                        <div class="fish-voice-card-head">
                          <span
                            class={`fish-avatar ${fishAvatarClass(voice.name)}`}
                            aria-hidden="true"
                          >
                            {fishInitials(voice.name)}
                          </span>
                          <div class="fish-voice-meta">
                            <strong class="fish-voice-name" title={voice.name}>
                              {voice.name}
                            </strong>
                            <div class="fish-voice-badges">
                              {voice.recommended && (
                                <span class="fish-badge fish-badge-recommended">
                                  ★ Recomendada
                                </span>
                              )}
                              <span class="fish-badge">{catLabel}</span>
                              {langs && <span class="fish-badge">{langs}</span>}
                            </div>
                          </div>
                          <button
                            class={`fish-fav-btn ${isFav ? 'is-favorited' : ''}`}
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
                            {isFav ? '★' : '☆'}
                          </button>
                        </div>

                        {voice.description && (
                          <p class="fish-voice-desc">{voice.description}</p>
                        )}

                        <div class="fish-voice-actions">
                          <button
                            class="btn btn-ghost btn-small"
                            type="button"
                            onClick={() => void handlePreviewFishVoice(voice)}
                          >
                            {isPreviewing ? '⏹ Detener' : '▶ Escuchar'}
                          </button>
                          <button
                            class={`btn ${isSelected ? 'btn-primary' : 'btn-secondary'} btn-small`}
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
                            {isSelected ? '✓ Activa' : 'Seleccionar'}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>

        <footer class="card-foot">
          <div class="card-foot-group">
            <button
              class="btn btn-primary btn-small"
              type="button"
              onClick={() => {
                stopPreview();
                void onTestTts();
              }}
            >
              <Icon name="play" />
              Probar voz
            </button>
            <button
              class="btn btn-ghost btn-small"
              type="button"
              onClick={onSkipTts}
            >
              Saltar
            </button>
            <button
              class="btn btn-ghost btn-small"
              type="button"
              onClick={() => {
                stopPreview();
                onToggleMuteTts();
              }}
            >
              {queueState.isMuted ? 'Reanudar voz' : 'Silenciar voz'}
            </button>
          </div>
          <span class={queueChip.className}>{queueChip.text}</span>
        </footer>
      </section>
    </div>
  );
}
