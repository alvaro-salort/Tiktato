import { render, type TargetedKeyboardEvent, type TargetedSubmitEvent } from 'preact';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { SoundEngine } from '../shared/audio-engine';
import type { SettingsPatch, TiktatoApi } from '../shared/ipc';
import {
  TTSQueue,
  formatChatTTS,
  formatGiftTTS,
  shouldReadChatMessage,
  type TtsQueueState
} from '../shared/tts-engine';
import type {
  AlertPayload,
  AlertRule,
  AppState,
  EventType,
  JarConfig,
  NormalizedEvent,
  PublicOverlayConfig,
  ReleaseNotes,
  ResolvedTheme,
  SoundFile,
  ThemePreference,
  TikTokStatus,
  TtsConfig,
  UpdateStatus
} from '../shared/types';
import { formatNumber } from '../shared/utils';
import {
  ConfirmDialog,
  HelpConnectDialog,
  JarSettingsDialog,
  SettingsDialog,
  SoundsLibraryDialog,
  WhatsNewDialog,
  type ToastNotice
} from './components/Dialogs';
import { Icon, type IconName } from './components/Icons';
import { JarView } from './components/JarView';
import { OverlayView } from './components/OverlayView';
import { SoundsView, type ConfirmPrompt } from './components/SoundsView';
import { TtsView, type FishKeyStatusState } from './components/TtsView';
import {
  EVENT_LABELS,
  TAB_STORAGE_KEY,
  THEME_STORAGE_KEY,
  deriveConnectionUiState,
  findCatalogGift,
  getResolvedTtsProvider,
  getResolvedVoiceId,
  getSpecificGiftRules,
  readSavedPlatform,
  resolveClientSound,
  resolveThemePreference,
  safeRendererImageUrl,
  storeSavedPlatform,
  type BroadcastPlatform
} from './lib/helpers';

export type TabId = 'sounds' | 'overlay' | 'jar' | 'tts';

const TABS: readonly { id: TabId; label: string; icon: IconName }[] = [
  { id: 'sounds', label: 'Sonidos y Alertas', icon: 'music' },
  { id: 'overlay', label: 'Overlay de Alertas', icon: 'monitor' },
  { id: 'jar', label: 'Frasco de Donaciones', icon: 'coins' },
  { id: 'tts', label: 'Voz del Chat (TTS)', icon: 'volume' }
];

function readSavedTab(): TabId {
  try {
    const raw = localStorage.getItem(TAB_STORAGE_KEY);
    if (raw === 'sounds' || raw === 'overlay' || raw === 'jar' || raw === 'tts') {
      return raw;
    }
  } catch {
    // Ignored.
  }
  return 'sounds';
}

function readSavedThemePref(): ThemePreference {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'auto') return raw;
  } catch {
    // Ignored.
  }
  return 'auto';
}

function storeThemePref(pref: ThemePreference): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, pref);
  } catch {
    // Ignored.
  }
}

export function mergeIncomingState(
  prev: AppState | null,
  next: AppState | null | undefined
): AppState | null {
  if (!next) return prev;
  if (!Array.isArray(next.gifts) && Array.isArray(prev?.gifts)) {
    return { ...next, gifts: prev.gifts };
  }
  return next;
}

interface PendingConfirm extends ConfirmPrompt {
  resolve: (accepted: boolean) => void;
}

export interface AppProps {
  apiOverride?: TiktatoApi | null;
}

export function App({ apiOverride }: AppProps = {}) {
  const api: TiktatoApi | undefined =
    apiOverride !== undefined ? (apiOverride ?? undefined) : window.tiktato;

  const [state, setState] = useState<AppState | null>(null);
  const [loading, setLoading] = useState(Boolean(api));
  const [errorBanner, setErrorBanner] = useState('');
  const [activeTab, setActiveTab] = useState<TabId>(() => readSavedTab());
  const [usernameDraft, setUsernameDraft] = useState('');

  // Theme state
  const [themePref, setThemePref] = useState<ThemePreference>(() => readSavedThemePref());
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(() =>
    resolveThemePreference(readSavedThemePref())
  );

  // Dialogs
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<'general' | 'integrations'>('general');
  const [focusFishInSettings, setFocusFishInSettings] = useState(false);
  const [broadcastPlatform, setBroadcastPlatform] = useState<BroadcastPlatform>(() =>
    readSavedPlatform()
  );
  const [helpOpen, setHelpOpen] = useState(false);
  const [soundsLibOpen, setSoundsLibOpen] = useState(false);
  const [jarSettingsOpen, setJarSettingsOpen] = useState(false);
  const [whatsNewNotes, setWhatsNewNotes] = useState<ReleaseNotes | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);

  const usernameInputRef = useRef<HTMLInputElement>(null);

  // Toast
  const [toast, setToast] = useState<ToastNotice | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // TTS & Fish status
  const [ttsQueueState, setTtsQueueState] = useState<TtsQueueState>({
    speaking: false,
    current: null,
    queueLength: 0,
    isMuted: false
  });
  const [fishKeyStatus, setFishKeyStatus] = useState<FishKeyStatusState>({
    status: 'idle',
    message: '',
    credit: null
  });

  // Updater banner
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>({ status: 'idle' });
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [downloadingUpdate, setDownloadingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const manualUpdateCheckRef = useRef(false);

  // Refs for audio engines, latest state & tab buttons
  const stateRef = useRef<AppState | null>(null);
  const audioRef = useRef<SoundEngine | null>(null);
  const ttsQueueRef = useRef<TTSQueue | null>(null);
  const tabButtonRefs = useRef<Record<TabId, HTMLButtonElement | null>>({
    sounds: null,
    overlay: null,
    jar: null,
    tts: null
  });

  const applyState = useCallback((next: AppState | null | undefined) => {
    setState((prev) => {
      const merged = mergeIncomingState(prev, next);
      stateRef.current = merged;
      return merged;
    });
  }, []);

  const showToast = useCallback((message: string, kind: 'info' | 'error' = 'info') => {
    if (!message) return;
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast({ message, kind });
    toastTimerRef.current = window.setTimeout(
      () => {
        setToast(null);
        toastTimerRef.current = null;
      },
      kind === 'error' ? 5000 : 3000
    );
  }, []);

  const confirmAction = useCallback((prompt: ConfirmPrompt): Promise<boolean> => {
    return new Promise((resolve) => {
      setPendingConfirm((prev) => {
        if (prev) prev.resolve(false);
        return { ...prompt, resolve };
      });
    });
  }, []);

  const resolveConfirm = useCallback((accepted: boolean) => {
    setPendingConfirm((prev) => {
      if (prev) prev.resolve(accepted);
      return null;
    });
  }, []);

  // Initialize SoundEngine and TTSQueue once (with real WebSocket ducking!)
  useEffect(() => {
    const audio = new SoundEngine();
    const ttsQueue = new TTSQueue({
      soundEngine: audio,
      onStateChange: (nextQueueState) => setTtsQueueState(nextQueueState),
      onDuckChange: (active, level) => {
        api?.setTtsDucking?.({ active, level });
      },
      fishSynthesizer: async ({ text, referenceId, model, speed }) => {
        if (!api?.fishSynthesize) {
          return { ok: false, error: 'Síntesis de Fish Audio no disponible' };
        }
        return api.fishSynthesize({ text, referenceId, model, speed });
      }
    });
    audioRef.current = audio;
    ttsQueueRef.current = ttsQueue;

    const unlockOnce = () => {
      void audio.unlock().catch(() => {});
    };
    document.addEventListener('click', unlockOnce, { once: true });

    return () => {
      document.removeEventListener('click', unlockOnce);
      ttsQueue.clear();
      audio.stopAll();
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, [api]);

  // Apply resolved theme to <html data-theme> and run 60s clock when auto
  useEffect(() => {
    const resolved = resolveThemePreference(themePref);
    setResolvedTheme(resolved);
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = resolved;
    }
    storeThemePref(themePref);

    if (themePref !== 'auto') return;
    const timer = window.setInterval(() => {
      const next = resolveThemePreference('auto');
      setResolvedTheme((prev) => {
        if (prev !== next && typeof document !== 'undefined') {
          document.documentElement.dataset.theme = next;
        }
        return next;
      });
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [themePref]);

  // Sync username draft from server state when it updates externally
  useEffect(() => {
    if (state?.username !== undefined) {
      setUsernameDraft((prev) => (prev === '' || prev === state.username ? state.username : prev));
    }
  }, [state?.username]);

  // Bootstrap and subscribe to Electron IPC events
  useEffect(() => {
    if (!api) {
      setLoading(false);
      setErrorBanner('Esta interfaz debe abrirse dentro de TikTato (Electron).');
      return;
    }

    let cancelled = false;
    const unsubs: Array<() => void> = [];

    const handleIncomingEvent = (event: NormalizedEvent) => {
      const queue = ttsQueueRef.current;
      const curState = stateRef.current;
      if (!queue || !event) return;

      if (event.type === 'imDelete') {
        queue.removeByModeration({
          deleteMsgIds: event.deleteMsgIds,
          deleteUserIds: event.deleteUserIds
        });
        return;
      }

      if (!curState?.tts?.enabled) return;
      const tts = curState.tts;
      const username = event.displayName || event.username || 'Alguien';

      if (event.type === 'chat') {
        if (!shouldReadChatMessage(event, tts)) return;
        const comment = event.comment || event.message || '';
        if (!comment) return;
        const text = formatChatTTS(username, comment, {
          readUsername: tts.readUsername !== false
        });
        queue.enqueue({
          text,
          msgId: event.msgId || '',
          userId: event.userId || '',
          type: 'chat',
          test: Boolean(event.test),
          voiceId: getResolvedVoiceId(tts),
          voiceProvider: getResolvedTtsProvider(tts),
          voiceLanguage: tts.voiceLanguage || 'es-ES',
          fishModel: tts.fishModel || undefined,
          volume: (curState.masterVolume ?? 0.8) * (tts.volume ?? 0.8),
          ducking: tts.ducking !== false,
          duckingLevel: tts.duckingLevel ?? 0.25,
          antiSpam: Boolean(tts.antiSpam),
          maxChars: tts.maxChars || 120
        });
        return;
      }

      if (event.type === 'gift') {
        if (!tts.giftsEnabled) return;
        const shouldSuppress =
          event.ttsSuppress !== undefined
            ? Boolean(event.ttsSuppress)
            : Boolean(event.suppressAlert) ||
              (event.repeatEnd === false && !tts.playEveryStreak);
        if (shouldSuppress) return;
        const minCoins = Number(tts.minCoins ?? 1);
        const coins = Number(event.coins || 0);
        if (coins < minCoins) return;
        const text = formatGiftTTS(username, event.giftName || 'un regalo', event.repeatCount || 1);
        const giftMsgId = event.msgId
          ? tts.playEveryStreak
            ? `${event.msgId}:${event.repeatCount || 1}`
            : String(event.msgId)
          : '';
        queue.enqueue({
          text,
          msgId: giftMsgId,
          userId: event.userId || '',
          type: 'gift',
          test: Boolean(event.test),
          voiceId: getResolvedVoiceId(tts),
          voiceProvider: getResolvedTtsProvider(tts),
          voiceLanguage: tts.voiceLanguage || 'es-ES',
          fishModel: tts.fishModel || undefined,
          volume: (curState.masterVolume ?? 0.8) * (tts.volume ?? 0.8),
          ducking: tts.ducking !== false,
          duckingLevel: tts.duckingLevel ?? 0.25,
          antiSpam: Boolean(tts.antiSpam),
          maxChars: tts.maxChars || 120
        });
      }
    };

    const handleAlert = (alert: AlertPayload) => {
      const audio = audioRef.current;
      const curState = stateRef.current;
      if (!audio || !alert?.sound) return;
      const allowDashboard =
        Boolean(curState?.playInDashboard) || (Boolean(alert.test) && !alert.hasOverlay);
      if (!allowDashboard) return;
      const master = alert.test
        ? Math.max(0.25, Number(curState?.masterVolume ?? 0.8))
        : Number(curState?.masterVolume ?? 0.8);
      void audio.play(alert.sound, master * Number(alert.sound.volume ?? 1));
    };

    const handleStatus = (status: TikTokStatus) => {
      setState((prev) => {
        if (!prev) return prev;
        const updated = { ...prev, status };
        stateRef.current = updated;
        return updated;
      });
    };

    const handleUpdateStatus = (info: UpdateStatus) => {
      if (!info) return;
      setUpdateStatus(info);
      if (info.status === 'available' || info.status === 'ready') {
        setUpdateDismissed(false);
        setDownloadingUpdate(false);
        manualUpdateCheckRef.current = false;
      } else if (info.status === 'downloading') {
        setUpdateDismissed(false);
        setDownloadingUpdate(true);
      } else if (info.status === 'not-available') {
        if (manualUpdateCheckRef.current) {
          manualUpdateCheckRef.current = false;
          showToast('Ya tienes la última versión de TikTato');
        }
      } else if (info.status === 'error') {
        setDownloadingUpdate(false);
        setInstallingUpdate(false);
        manualUpdateCheckRef.current = false;
        showToast(info.message || 'Error al comprobar o descargar la actualización', 'error');
      }
    };

    if (typeof api.onState === 'function') {
      unsubs.push(api.onState((nextState) => applyState(nextState)));
    }
    if (typeof api.onStatus === 'function') {
      unsubs.push(api.onStatus(handleStatus));
    }
    if (typeof api.onAlert === 'function') {
      unsubs.push(api.onAlert(handleAlert));
    }
    if (typeof api.onIncomingEvent === 'function') {
      unsubs.push(api.onIncomingEvent(handleIncomingEvent));
    }
    if (typeof api.onUpdateStatus === 'function') {
      unsubs.push(api.onUpdateStatus(handleUpdateStatus));
    }

    api
      .bootstrap()
      .then((initial) => {
        if (cancelled) return;
        applyState(initial);
        setUsernameDraft(initial.username || '');
        if (initial.whatsNew) {
          setWhatsNewNotes(initial.whatsNew);
        }
        const configuredTheme: ThemePreference =
          initial.theme === 'light' || initial.theme === 'dark' || initial.theme === 'auto'
            ? initial.theme
            : 'auto';
        setThemePref(configuredTheme);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoading(false);
        setErrorBanner(
          err instanceof Error ? err.message : 'No se pudo iniciar la interfaz de TikTato.'
        );
      });

    return () => {
      cancelled = true;
      for (const unsub of unsubs) {
        try {
          unsub();
        } catch {
          // Ignored.
        }
      }
    };
  }, [api, applyState, showToast]);

  // Actions
  const selectTab = (tab: TabId, focus = false) => {
    setActiveTab(tab);
    try {
      localStorage.setItem(TAB_STORAGE_KEY, tab);
    } catch {
      // Ignored.
    }
    if (focus) {
      tabButtonRefs.current[tab]?.focus();
    }
  };

  const handleTabKeyDown = (index: number, e: TargetedKeyboardEvent<HTMLButtonElement>) => {
    let nextIndex = -1;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      nextIndex = (index + 1) % TABS.length;
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      nextIndex = (index - 1 + TABS.length) % TABS.length;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else if (e.key === 'End') {
      nextIndex = TABS.length - 1;
    }
    if (nextIndex >= 0) {
      e.preventDefault();
      selectTab(TABS[nextIndex].id, true);
    }
  };

  const updateSettings = useCallback(
    async (patch: SettingsPatch, toastMessage = ''): Promise<boolean> => {
      if (!api) return false;
      try {
        const nextState = await api.updateSettings(patch);
        applyState(nextState);
        if (toastMessage) showToast(toastMessage);
        return true;
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'No se pudo guardar la configuración',
          'error'
        );
        return false;
      }
    },
    [api, applyState, showToast]
  );

  const handleThemeChange = (pref: ThemePreference) => {
    setThemePref(pref);
    void updateSettings({ theme: pref });
  };

  const handleToggleSidebarTheme = () => {
    const next: ThemePreference = resolvedTheme === 'dark' ? 'light' : 'dark';
    handleThemeChange(next);
  };

  const handleConnect = async (
    username: string,
    advanced?: { sessionId?: string; ttTargetIdc?: string; roomId?: string }
  ) => {
    if (!api) return;
    setErrorBanner('');
    try {
      const result = await api.connect({
        username,
        sessionId: advanced?.sessionId || '',
        ttTargetIdc: advanced?.ttTargetIdc || '',
        roomId: advanced?.roomId || ''
      });
      const fresh = await api.bootstrap();
      applyState(fresh);
      if (!result.ok) {
        const msg = result.error || 'No se pudo conectar.';
        setErrorBanner(msg);
        showToast(msg, 'error');
      } else {
        showToast('Conectado a TikTok LIVE');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo conectar.';
      setErrorBanner(msg);
      showToast(msg, 'error');
    }
  };

  const handleDisconnect = async () => {
    if (!api) return;
    try {
      const nextState = await api.disconnect();
      applyState(nextState);
      showToast('Desconectado');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo desconectar', 'error');
    }
  };

  const handleSaveRules = async (
    rules: AlertRule[],
    toastMessage = 'Reglas guardadas'
  ): Promise<boolean> => {
    if (!api) return false;
    try {
      const nextState = await api.saveRules(rules);
      applyState(nextState);
      if (toastMessage) showToast(toastMessage);
      return true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudieron guardar las reglas', 'error');
      return false;
    }
  };

  const handleImportSound = async (): Promise<SoundFile | null> => {
    if (!api) return null;
    try {
      const result = await api.importSound();
      if (result.canceled) return null;
      if (result.error) {
        showToast(result.error, 'error');
        return null;
      }
      const fresh = await api.bootstrap();
      applyState(fresh);
      const imported = result.sound || fresh.sounds[fresh.sounds.length - 1] || null;
      if (imported) {
        showToast(`Sonido «${imported.name}» añadido`);
      }
      return imported;
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo añadir el sonido', 'error');
      return null;
    }
  };

  const handlePlatformChange = (platform: BroadcastPlatform) => {
    setBroadcastPlatform(platform);
    storeSavedPlatform(platform);
  };

  const handleDeleteSound = async (sound: SoundFile) => {
    if (!api) return;
    const confirmed = await confirmAction({
      title: 'Eliminar sonido',
      message: `Se eliminará «${sound.name}». Las reglas que lo usen pasarán a Moneda.`,
      acceptLabel: 'Eliminar sonido',
      destructive: true
    });
    if (!confirmed) return;
    try {
      const res = await api.deleteSound(sound.id);
      if (!res?.ok) {
        showToast(res?.error || 'No se pudo eliminar el sonido', 'error');
        return;
      }
      const fresh = await api.bootstrap();
      applyState(fresh);
      showToast('Sonido eliminado');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo eliminar el sonido', 'error');
    }
  };

  const handlePreviewSound = async (soundId: string, ruleVolume = 1) => {
    const audio = audioRef.current;
    const curState = stateRef.current;
    const sound = resolveClientSound(soundId, curState?.sounds || []);
    if (!audio || !sound) {
      showToast('El archivo de sonido no está disponible', 'error');
      return;
    }
    try {
      const baseVolume = Math.max(0.25, Number(curState?.masterVolume ?? 0.8));
      await audio.preview(sound, baseVolume * Number(ruleVolume ?? 1));
      showToast(`Reproduciendo ${sound.name}`);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : `No se pudo reproducir ${sound.name}`,
        'error'
      );
    }
  };

  const handleRefreshGifts = async () => {
    if (!api) return;
    try {
      const nextState = await api.refreshGifts();
      applyState(nextState);
      showToast(`Catálogo actualizado (${nextState.gifts?.length || 0} regalos)`);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo actualizar el catálogo de regalos',
        'error'
      );
    }
  };

  const handleTestEvent = async (type: EventType) => {
    if (!api) return;
    const curState = stateRef.current;
    try {
      if (type === 'gift' && curState) {
        const firstSpecific = getSpecificGiftRules(curState.rules).find(
          (item) => item.enabled !== false
        );
        if (firstSpecific) {
          const catalogGift = findCatalogGift(curState.gifts || [], {
            giftId: firstSpecific.giftId,
            giftName: firstSpecific.giftName
          });
          const giftName = firstSpecific.giftName || catalogGift?.name || 'Rosa';
          const coins = Math.max(
            1,
            Number(firstSpecific.minCoins) || Number(catalogGift?.coins) || 1
          );
          const res = await api.testEvent({
            type: 'gift',
            giftId: firstSpecific.giftId || catalogGift?.id || '',
            giftName,
            giftImageUrl: safeRendererImageUrl(
              firstSpecific.giftImageUrl || catalogGift?.imageUrl || ''
            ),
            coins,
            repeatCount: 1
          });
          if (res?.state) applyState(res.state);
          showToast(`Alerta de prueba enviada: ${giftName}`);
          return;
        }
      }

      const res = await api.testEvent({
        type,
        giftId: type === 'gift' ? '5655' : '',
        giftName: type === 'gift' ? 'Rosa' : '',
        coins: type === 'gift' ? 1 : 0,
        repeatCount: type === 'like' ? 25 : 1,
        message:
          type === 'chat'
            ? '¡Hola a todos! Este es un mensaje de prueba de chat en directo.'
            : ''
      });
      if (res?.state) applyState(res.state);
      showToast(`Evento de prueba enviado: ${EVENT_LABELS[type]}`);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo enviar el evento de prueba',
        'error'
      );
    }
  };

  // Overlay & Jar actions
  const handleOpenOverlayStudio = async () => {
    if (!api) return;
    try {
      const res = await api.openOverlayStudio({ bg: 'green' });
      if (res?.error) {
        showToast(res.error, 'error');
      } else {
        showToast('Ventana de overlay abierta para TikTok LIVE Studio');
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo abrir la ventana del overlay',
        'error'
      );
    }
  };

  const handleCopyOverlayUrl = async () => {
    if (!api) return;
    try {
      await api.copyOverlayUrl();
      showToast('Enlace del overlay copiado');
    } catch {
      showToast('No se pudo copiar el enlace del overlay', 'error');
    }
  };

  const handleOpenOverlayBrowser = async () => {
    if (!api) return;
    try {
      await api.openOverlay();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo abrir el overlay', 'error');
    }
  };

  const handleOpenJarStudio = async () => {
    if (!api) return;
    try {
      const res = await api.openJarStudio({ bg: 'green' });
      if (res?.error) {
        showToast(res.error, 'error');
      } else {
        showToast('Ventana del frasco abierta para TikTok LIVE Studio');
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo abrir la ventana del frasco',
        'error'
      );
    }
  };

  const handleCopyJarUrl = async () => {
    if (!api) return;
    try {
      await api.copyJarUrl();
      showToast('Enlace del frasco copiado');
    } catch {
      showToast('No se pudo copiar el enlace del frasco', 'error');
    }
  };

  const handleOpenJarBrowser = async () => {
    if (!api) return;
    try {
      await api.openJar();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo abrir el frasco', 'error');
    }
  };

  const handleTestJarGift = async (sample: {
    giftName: string;
    coins: number;
    repeatCount: number;
  }) => {
    if (!api) return;
    try {
      const res = await api.testJarGift(sample);
      if (res?.state) applyState(res.state);
      showToast(
        sample.repeatCount > 1
          ? `Combo ${sample.giftName} ×${sample.repeatCount} enviado al frasco`
          : `${sample.giftName} de prueba enviada al frasco`
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo enviar el regalo de prueba',
        'error'
      );
    }
  };

  const handleResetJar = async () => {
    if (!api) return;
    const confirmed = await confirmAction({
      title: 'Vaciar frasco',
      message: 'Se reiniciarán las monedas, los regalos y el ranking de donantes.',
      acceptLabel: 'Vaciar frasco',
      destructive: true
    });
    if (!confirmed) return;
    try {
      const nextState = await api.resetJar();
      applyState(nextState);
      showToast('Frasco reiniciado');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo reiniciar el frasco', 'error');
    }
  };

  // Fish Audio & TTS actions
  const handleSaveFishKey = async (apiKey: string): Promise<boolean> => {
    if (!api) return false;
    try {
      const res = await api.fishSetApiKey(apiKey);
      setFishKeyStatus({ status: 'idle', message: '', credit: null });
      setState((prev) => {
        if (!prev) return prev;
        const next = { ...prev, hasFishApiKey: Boolean(res?.hasFishApiKey) };
        stateRef.current = next;
        return next;
      });
      showToast('API Key de Fish Audio guardada');
      return true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo guardar la API Key', 'error');
      return false;
    }
  };

  const handleTestFishKey = async (apiKey?: string): Promise<boolean> => {
    if (!api) return false;
    setFishKeyStatus({ status: 'testing', message: '', credit: null });
    try {
      const res = await api.fishTestKey(apiKey || '');
      if (res?.valid) {
        if (apiKey) {
          await api.fishSetApiKey(apiKey);
          setState((prev) => {
            if (!prev) return prev;
            const next = { ...prev, hasFishApiKey: true };
            stateRef.current = next;
            return next;
          });
        }
        setFishKeyStatus({
          status: 'valid',
          message: '',
          credit: res.credit ?? null
        });
        showToast('Conexión con Fish Audio verificada');
        return true;
      }
      const errMsg = res?.error || 'API Key inválida';
      setFishKeyStatus({ status: 'invalid', message: errMsg, credit: null });
      showToast(errMsg, 'error');
      return false;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Error al probar conexión';
      setFishKeyStatus({ status: 'invalid', message: errMsg, credit: null });
      showToast(errMsg, 'error');
      return false;
    }
  };

  const handleDeleteFishKey = async () => {
    if (!api) return;
    const confirmed = await confirmAction({
      title: 'Eliminar API Key de Fish Audio',
      message: 'Se eliminará tu clave guardada de este equipo.',
      acceptLabel: 'Eliminar clave',
      destructive: true
    });
    if (!confirmed) return;
    try {
      await api.fishSetApiKey('');
      setFishKeyStatus({ status: 'idle', message: '', credit: null });
      setState((prev) => {
        if (!prev) return prev;
        const next = { ...prev, hasFishApiKey: false };
        stateRef.current = next;
        return next;
      });
      showToast('API Key de Fish Audio eliminada');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo eliminar la API Key', 'error');
    }
  };

  const handleClearFishCache = async (): Promise<boolean> => {
    ttsQueueRef.current?.clearAudioCache();
    if (!api?.fishClearCache) return true;
    try {
      await api.fishClearCache();
      showToast('Caché de Fish Audio vaciada');
      return true;
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo limpiar la caché de Fish Audio',
        'error'
      );
      return false;
    }
  };

  const handleTestTts = async () => {
    const audio = audioRef.current;
    const queue = ttsQueueRef.current;
    const curState = stateRef.current;
    if (!audio || !queue || !curState) return;
    try {
      await audio.unlock();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo activar el audio', 'error');
      return;
    }
    const tts = curState.tts;
    const provider = getResolvedTtsProvider(tts);
    const voiceId = getResolvedVoiceId(tts);
    if (provider === 'fish' && !curState.hasFishApiKey) {
      showToast(
        'Configura tu API Key de Fish Audio para usar esta voz (reproduciendo respaldo local).',
        'error'
      );
    }
    queue.enqueue({
      text: '¡Hola! La voz y el texto a voz de TikTato están funcionando en directo.',
      type: 'test',
      test: true,
      voiceId,
      voiceProvider: provider,
      voiceLanguage: tts.voiceLanguage || 'es-ES',
      fishModel: tts.fishModel || undefined,
      volume: (curState.masterVolume ?? 0.8) * (tts.volume ?? 0.8),
      ducking: tts.ducking !== false,
      duckingLevel: tts.duckingLevel ?? 0.25,
      antiSpam: Boolean(tts.antiSpam),
      maxChars: tts.maxChars || 120
    });
    showToast('Reproduciendo prueba de voz…');
  };

  const handleSkipTts = () => {
    ttsQueueRef.current?.skip();
    showToast('Mensaje de voz saltado');
  };

  const handleToggleMuteTts = () => {
    const queue = ttsQueueRef.current;
    if (!queue) return;
    if (queue.isMuted) {
      queue.mute(false);
      showToast('Voz reanudada');
    } else {
      queue.mute(true);
      showToast('Cola de voz silenciada y vaciada');
    }
  };

  // TikTok QR Login / Logout
  const handleLoginTikTok = async () => {
    if (!api) return;
    try {
      const res = await api.loginTikTok();
      if (res?.canceled) return;
      if (!res?.ok) {
        showToast(res?.error || 'No se pudo iniciar sesión en TikTok', 'error');
        return;
      }
      const fresh = await api.bootstrap();
      applyState(fresh);
      showToast('Sesión de TikTok guardada');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo iniciar sesión en TikTok',
        'error'
      );
    }
  };

  const handleClearSession = async () => {
    if (!api) return;
    const confirmed = await confirmAction({
      title: 'Borrar sesión de TikTok',
      message: 'Se borrarán las cookies guardadas y tendrás que iniciar sesión otra vez.',
      acceptLabel: 'Borrar sesión',
      destructive: true
    });
    if (!confirmed) return;
    try {
      await api.logoutTikTok();
      await updateSettings({ clearSession: true }, 'Sesión borrada');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo borrar la sesión', 'error');
    }
  };

  // Updater actions
  const handleCheckUpdates = async () => {
    if (!api?.checkForUpdates) return;
    manualUpdateCheckRef.current = true;
    try {
      const res = (await api.checkForUpdates()) as { ok?: boolean; error?: string } | null;
      if (res && res.ok === false) {
        manualUpdateCheckRef.current = false;
        showToast(
          res.error || 'Las actualizaciones automáticas solo están disponibles en la versión instalada.',
          'info'
        );
      }
    } catch (err) {
      manualUpdateCheckRef.current = false;
      showToast(
        err instanceof Error ? err.message : 'No se pudieron comprobar actualizaciones',
        'error'
      );
    }
  };

  const handleDownloadUpdate = async () => {
    if (!api?.downloadUpdate) return;
    setDownloadingUpdate(true);
    try {
      const res = (await api.downloadUpdate()) as { ok?: boolean; error?: string } | null;
      if (res && res.ok === false) {
        setDownloadingUpdate(false);
        showToast(res.error || 'Error al descargar la actualización', 'error');
      }
    } catch (err) {
      setDownloadingUpdate(false);
      showToast(
        err instanceof Error ? err.message : 'Error al descargar la actualización',
        'error'
      );
    }
  };

  const handleInstallUpdate = async () => {
    if (!api?.installUpdate) return;
    setInstallingUpdate(true);
    try {
      const res = await api.installUpdate();
      if (res && res.ok === false) {
        setInstallingUpdate(false);
        showToast(res.error || 'No se pudo instalar la actualización', 'error');
      }
    } catch (err) {
      setInstallingUpdate(false);
      showToast(
        err instanceof Error ? err.message : 'No se pudo instalar la actualización',
        'error'
      );
    }
  };

  const conn = deriveConnectionUiState(state?.status);
  const anyDialogOpen =
    settingsOpen ||
    helpOpen ||
    soundsLibOpen ||
    jarSettingsOpen ||
    Boolean(whatsNewNotes) ||
    Boolean(pendingConfirm);

  const showUpdateBanner =
    !updateDismissed &&
    (updateStatus.status === 'available' ||
      updateStatus.status === 'downloading' ||
      updateStatus.status === 'ready' ||
      updateStatus.status === 'error');

  const handleSessionConnectSubmit = async (e: TargetedSubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (conn.disableConnect) return;
    const cleaned = usernameDraft.trim().replace(/^@/, '');
    if (!cleaned) {
      showToast('Escribe el usuario de TikTok que está en directo.', 'error');
      usernameInputRef.current?.focus();
      return;
    }
    await handleConnect(cleaned);
  };

  const sidebarStatusSubtext = conn.isConnected
    ? state?.username
      ? `@${state.username}`
      : 'En directo'
    : conn.message || 'Sin directo activo';

  return (
    <div class="app">
      {toast && !anyDialogOpen && (
        <div
          class={`toast ${toast.kind === 'error' ? 'is-error' : ''}`}
          role="alert"
          aria-live="assertive"
        >
          {toast.message}
        </div>
      )}

      <aside class="app-sidebar" aria-label="Navegación principal">
        <div class="sidebar-inner">
          <div class="sidebar-brand">
            <img class="sidebar-logo" src="assets/logo.png" alt="Logo de TikTato" />
            <div class="sidebar-brand-text">
              <span class="sidebar-brand-name">TikTato</span>
              <span class="sidebar-version">v{state?.appVersion || '2.2.0'}</span>
            </div>
          </div>

          <div class={`sidebar-status status-${conn.kind}`} aria-live="polite">
            <span class="sidebar-status-dot" aria-hidden="true" />
            <div class="sidebar-status-copy">
              <strong>{conn.label}</strong>
              <span>{sidebarStatusSubtext}</span>
            </div>
          </div>

          <nav class="sidebar-nav" role="tablist" aria-label="Secciones de la aplicación">
            {TABS.map((tab, index) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabButtonRefs.current[tab.id] = el;
                  }}
                  id={`tab-${tab.id}`}
                  class={`nav-tab ${isActive ? 'is-active' : ''}`}
                  role="tab"
                  aria-controls={`panel-${tab.id}`}
                  aria-selected={isActive}
                  tabIndex={isActive ? 0 : -1}
                  type="button"
                  onClick={() => selectTab(tab.id)}
                  onKeyDown={(e) => handleTabKeyDown(index, e)}
                >
                  <Icon name={tab.icon} />
                  <span class="nav-tab-label">{tab.label}</span>
                </button>
              );
            })}
          </nav>

          <div class="sidebar-foot">
            <button
              class="sidebar-action"
              type="button"
              title={resolvedTheme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              onClick={handleToggleSidebarTheme}
            >
              <Icon name={resolvedTheme === 'dark' ? 'sun' : 'moon'} />
              <span>{resolvedTheme === 'dark' ? 'Modo claro' : 'Modo oscuro'}</span>
            </button>

            <button
              class="sidebar-action"
              type="button"
              disabled={!state}
              onClick={() => {
                setSettingsInitialTab('general');
                setFocusFishInSettings(false);
                setSettingsOpen(true);
              }}
            >
              <Icon name="settings" />
              <span>Ajustes</span>
            </button>

            <button
              class="sidebar-action"
              type="button"
              disabled={!state}
              onClick={() => setHelpOpen(true)}
            >
              <Icon name="help" />
              <span>Ayuda y conexión</span>
            </button>
          </div>
        </div>
      </aside>

      <div class="app-main">
        {state && (
          <header class="session-bar">
            <form class="session-connect" onSubmit={(e) => void handleSessionConnectSubmit(e)}>
              <label class="input-prefix" for="username">
                <span class="prefix-at" aria-hidden="true">
                  @
                </span>
                <input
                  ref={usernameInputRef}
                  id="username"
                  name="username"
                  type="text"
                  autocomplete="off"
                  placeholder="usuario"
                  maxLength={80}
                  aria-label="Usuario de TikTok LIVE"
                  value={usernameDraft}
                  disabled={conn.disableConnect}
                  onInput={(e) => setUsernameDraft(e.currentTarget.value)}
                />
              </label>
              {!conn.isConnected && (
                <button
                  class="btn btn-primary"
                  type="submit"
                  disabled={conn.disableConnect}
                >
                  {conn.isConnecting ? (conn.isReconnecting ? 'Buscando…' : 'Conectando…') : 'Conectar'}
                </button>
              )}
              {conn.canDisconnect && (
                <button
                  class="btn btn-ghost"
                  type="button"
                  onClick={() => void handleDisconnect()}
                >
                  Desconectar
                </button>
              )}
            </form>

            <div class="session-stats" aria-label="Resumen de la sesión">
              <div class="stat-item" title="Espectadores en vivo">
                <Icon name="eye" className="icon-sm" />
                <strong>{formatNumber(state.status?.viewerCount || 0)}</strong>
                <span>Viendo</span>
              </div>
              <span class="stat-sep" aria-hidden="true" />
              <div class="stat-item" title="Regalos recibidos">
                <Icon name="gift" className="icon-sm" />
                <strong>{formatNumber(state.stats?.gifts ?? 0)}</strong>
                <span>Regalos</span>
              </div>
              <span class="stat-sep" aria-hidden="true" />
              <div class="stat-item" title="Monedas acumuladas">
                <Icon name="coins" className="icon-sm" />
                <strong>{formatNumber(state.stats?.coins ?? 0)}</strong>
                <span>Monedas</span>
              </div>
              <span class="stat-sep" aria-hidden="true" />
              <div class="stat-item" title="Nuevos seguidores">
                <Icon name="follow" className="icon-sm" />
                <strong>{formatNumber(state.stats?.follows ?? 0)}</strong>
                <span>Follows</span>
              </div>
            </div>
          </header>
        )}

        <main class="workspace">
          {errorBanner && (
            <div class="error-banner" role="alert">
              <span>{errorBanner}</span>
              {api && (
                <button
                  class="icon-btn"
                  type="button"
                  aria-label="Cerrar error"
                  onClick={() => setErrorBanner('')}
                >
                  <Icon name="close" />
                </button>
              )}
            </div>
          )}

          {showUpdateBanner && (
            <div class="update-banner" role="status">
              <div class="update-banner-content">
                <span class="update-banner-icon">
                  <Icon name="update" />
                </span>
                <div class="update-banner-text">
                  <strong>
                    {updateStatus.status === 'ready'
                      ? `Versión ${updateStatus.version} lista`
                      : updateStatus.status === 'available'
                        ? `Nueva versión ${updateStatus.version} disponible`
                        : updateStatus.status === 'downloading'
                          ? 'Descargando actualización'
                          : 'Error de actualización'}
                  </strong>
                  <span>
                    {updateStatus.status === 'ready'
                      ? 'Descarga completada. Reinicia TikTato para aplicar los cambios.'
                      : updateStatus.status === 'available'
                        ? 'Hay una actualización lista para descargar.'
                        : updateStatus.status === 'downloading'
                          ? `Descargando actualización: ${Math.round(Number(updateStatus.percent || 0))}%`
                          : updateStatus.status === 'error'
                            ? updateStatus.message
                            : ''}
                  </span>
                </div>
              </div>
              <div class="update-banner-actions">
                {updateStatus.status === 'downloading' && (
                  <div class="update-progress-wrap" aria-hidden="true">
                    <div
                      class="update-progress-bar"
                      style={{
                        width: `${Math.max(0, Math.min(100, Math.round(Number(updateStatus.percent || 0))))}%`
                      }}
                    />
                  </div>
                )}
                {(updateStatus.status === 'available' || updateStatus.status === 'error') && (
                  <button
                    class="btn btn-primary btn-sm"
                    type="button"
                    disabled={downloadingUpdate}
                    onClick={() => void handleDownloadUpdate()}
                  >
                    {downloadingUpdate
                      ? 'Descargando…'
                      : updateStatus.status === 'error'
                        ? 'Reintentar'
                        : 'Descargar'}
                  </button>
                )}
                {updateStatus.status === 'ready' && (
                  <button
                    class="btn btn-success btn-sm"
                    type="button"
                    disabled={installingUpdate}
                    onClick={() => void handleInstallUpdate()}
                  >
                    {installingUpdate ? 'Instalando…' : 'Reiniciar e instalar'}
                  </button>
                )}
                <button
                  class="icon-btn"
                  type="button"
                  title="Cerrar aviso"
                  aria-label="Cerrar aviso de actualización"
                  onClick={() => setUpdateDismissed(true)}
                >
                  <Icon name="close" />
                </button>
              </div>
            </div>
          )}

          {!api ? (
            <section class="surface-box boot-state">
              <img class="boot-logo" src="assets/logo.png" alt="TikTato" />
              <h2>TikTato debe abrirse desde la aplicación de escritorio</h2>
              <p>
                No se detectó el puente de Electron (<code>window.tiktato</code>). Abre TikTato desde su acceso directo o con <code>npm start</code>.
              </p>
            </section>
          ) : loading || !state ? (
            <section class="surface-box boot-state">
              <img class="boot-logo" src="assets/logo.png" alt="TikTato" />
              <h2>Cargando TikTato…</h2>
              <p>Preparando configuración, sonidos y catálogo de regalos.</p>
            </section>
          ) : (
            <>
              {activeTab === 'sounds' && (
                <SoundsView
                  state={state}
                  onSaveRules={handleSaveRules}
                  onImportSound={handleImportSound}
                  onPreviewSound={handlePreviewSound}
                  onRefreshGifts={handleRefreshGifts}
                  onOpenSoundsLibrary={() => setSoundsLibOpen(true)}
                  onOpenAudioSettings={() => {
                    setSettingsInitialTab('general');
                    setFocusFishInSettings(false);
                    setSettingsOpen(true);
                  }}
                  onTestEvent={handleTestEvent}
                  onConfirm={confirmAction}
                  onShowToast={showToast}
                />
              )}

              {activeTab === 'overlay' && (
                <OverlayView
                  state={state}
                  platform={broadcastPlatform}
                  onPlatformChange={handlePlatformChange}
                  onUpdateOverlay={(patch: Partial<PublicOverlayConfig>) =>
                    updateSettings({ overlay: patch })
                  }
                  onOpenOverlayStudio={handleOpenOverlayStudio}
                  onCopyOverlayUrl={handleCopyOverlayUrl}
                  onOpenOverlayBrowser={handleOpenOverlayBrowser}
                  onTestGift={() => handleTestEvent('gift')}
                />
              )}

              {activeTab === 'jar' && (
                <JarView
                  state={state}
                  platform={broadcastPlatform}
                  onPlatformChange={handlePlatformChange}
                  onUpdateJar={(patch: Partial<JarConfig>, msg?: string) =>
                    updateSettings({ jar: patch }, msg)
                  }
                  onOpenJarStudio={handleOpenJarStudio}
                  onCopyJarUrl={handleCopyJarUrl}
                  onOpenJarBrowser={handleOpenJarBrowser}
                  onOpenJarSettings={() => setJarSettingsOpen(true)}
                  onTestJarGift={handleTestJarGift}
                  onResetJar={handleResetJar}
                />
              )}

              {activeTab === 'tts' && (
                <TtsView
                  state={state}
                  queueState={ttsQueueState}
                  fishKeyStatus={fishKeyStatus}
                  onUpdateTts={(patch: Partial<TtsConfig>, msg?: string) =>
                    updateSettings({ tts: patch }, msg)
                  }
                  onSaveFishKey={handleSaveFishKey}
                  onTestFishKey={handleTestFishKey}
                  onClearFishCache={handleClearFishCache}
                  onListFishVoices={(query) => api.fishListVoices(query)}
                  onSynthesizeFish={(req) => api.fishSynthesize(req)}
                  onOpenSettingsForFish={() => {
                    setSettingsInitialTab('integrations');
                    setFocusFishInSettings(true);
                    setSettingsOpen(true);
                  }}
                  onTestTts={handleTestTts}
                  onSkipTts={handleSkipTts}
                  onToggleMuteTts={handleToggleMuteTts}
                  onShowToast={showToast}
                />
              )}
            </>
          )}
        </main>
      </div>

      {state && (
        <>
          <SettingsDialog
            open={settingsOpen}
            initialTab={settingsInitialTab}
            state={state}
            themePreference={themePref}
            fishKeyStatus={fishKeyStatus}
            updateStatus={updateStatus}
            focusFishKey={focusFishInSettings}
            toast={settingsOpen && !pendingConfirm ? toast : null}
            onClose={() => {
              setSettingsOpen(false);
              setFocusFishInSettings(false);
            }}
            onThemeChange={handleThemeChange}
            onMasterVolumeChange={(vol) => void updateSettings({ masterVolume: vol })}
            onPlayInDashboardChange={(enabled) =>
              void updateSettings({ playInDashboard: enabled })
            }
            onToggleStreakRepeat={(enabled) =>
              void updateSettings({ soundsPlayEveryStreak: enabled })
            }
            onSaveFishKey={handleSaveFishKey}
            onTestFishKey={handleTestFishKey}
            onDeleteFishKey={handleDeleteFishKey}
            onCheckUpdates={handleCheckUpdates}
            onOpenDataFolder={async () => {
              try {
                await api?.openDataFolder();
              } catch (err) {
                showToast(
                  err instanceof Error ? err.message : 'No se pudo abrir la carpeta de datos',
                  'error'
                );
              }
            }}
          />

          <HelpConnectDialog
            open={helpOpen}
            state={state}
            toast={helpOpen && !pendingConfirm ? toast : null}
            onClose={() => setHelpOpen(false)}
            onLoginTikTok={handleLoginTikTok}
            onClearSession={handleClearSession}
            onAutoConnectChange={(enabled) => void updateSettings({ autoConnect: enabled })}
            onConnectWithAdvanced={async (advanced) => {
              const targetUser = usernameDraft.trim() || state.username || '';
              if (!targetUser) {
                selectTab('sounds');
                showToast('Escribe tu usuario de TikTok en la barra superior para conectar.', 'error');
                return;
              }
              await handleConnect(targetUser, advanced);
            }}
          />

          <SoundsLibraryDialog
            open={soundsLibOpen}
            sounds={state.sounds || []}
            toast={soundsLibOpen && !pendingConfirm ? toast : null}
            onClose={() => setSoundsLibOpen(false)}
            onPreviewSound={handlePreviewSound}
            onImportSound={handleImportSound}
            onDeleteSound={handleDeleteSound}
          />

          <JarSettingsDialog
            open={jarSettingsOpen}
            jar={state.jar}
            toast={jarSettingsOpen && !pendingConfirm ? toast : null}
            onClose={() => setJarSettingsOpen(false)}
            onUpdateJar={(patch) => updateSettings({ jar: patch })}
          />
        </>
      )}

      <ConfirmDialog
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title || 'Confirmar acción'}
        message={pendingConfirm?.message || ''}
        acceptLabel={pendingConfirm?.acceptLabel || 'Confirmar'}
        destructive={pendingConfirm?.destructive !== false}
        onCancel={() => resolveConfirm(false)}
        onAccept={() => resolveConfirm(true)}
      />

      <WhatsNewDialog
        open={Boolean(whatsNewNotes)}
        notes={whatsNewNotes}
        onClose={() => {
          setWhatsNewNotes(null);
          void updateSettings({ dismissWhatsNew: true });
        }}
      />
    </div>
  );
}

if (typeof document !== 'undefined') {
  const rootEl = document.getElementById('root');
  if (rootEl) {
    render(<App />, rootEl);
  }
}
