import { render, type TargetedKeyboardEvent, type TargetedSubmitEvent } from 'preact';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { SoundEngine } from '../shared/audio-engine';
import {
  normalizeLanguagePreference,
  resolveLanguagePreference,
  t as translate,
  type AppLocale,
  type LanguagePreference,
  type TranslationKey
} from '../shared/i18n';
import type { SettingsPatch, TiktatoApi } from '../shared/ipc';
import {
  TTSQueue,
  formatChatTTS,
  formatGiftTTS,
  localeFromVoiceLanguage,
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
  LANG_STORAGE_KEY,
  TAB_STORAGE_KEY,
  THEME_STORAGE_KEY,
  deriveConnectionUiState,
  findCatalogGift,
  getEventLabels,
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
import { I18nProvider } from './lib/i18n-context';

export type TabId = 'sounds' | 'overlay' | 'jar' | 'tts';

const TABS: readonly { id: TabId; labelKey: TranslationKey; icon: IconName }[] = [
  { id: 'sounds', labelKey: 'app.tab.sounds', icon: 'music' },
  { id: 'overlay', labelKey: 'app.tab.overlay', icon: 'monitor' },
  { id: 'jar', labelKey: 'app.tab.jar', icon: 'coins' },
  { id: 'tts', labelKey: 'app.tab.tts', icon: 'volume' }
];

function readSavedLocale(): AppLocale {
  try {
    const raw = localStorage.getItem(LANG_STORAGE_KEY);
    if (raw === 'es' || raw === 'en' || raw === 'pt') return raw;
  } catch {
    // Ignored.
  }
  return resolveLanguagePreference('auto');
}

function storeResolvedLocale(locale: AppLocale): void {
  try {
    localStorage.setItem(LANG_STORAGE_KEY, locale);
  } catch {
    // Ignored.
  }
}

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

  // Theme & language state
  const [themePref, setThemePref] = useState<ThemePreference>(() => readSavedThemePref());
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(() =>
    resolveThemePreference(readSavedThemePref())
  );
  const [languagePref, setLanguagePref] = useState<LanguagePreference>('auto');
  const [resolvedLocale, setResolvedLocale] = useState<AppLocale>(() => readSavedLocale());
  const localeRef = useRef<AppLocale>(resolvedLocale);
  localeRef.current = resolvedLocale;

  const tr = useCallback(
    (key: TranslationKey, params?: Readonly<Record<string, string | number>>) =>
      translate(localeRef.current, key, params),
    []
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
    if (next) {
      if (next.language) {
        setLanguagePref(normalizeLanguagePreference(next.language));
      }
      if (
        next.resolvedLanguage === 'es' ||
        next.resolvedLanguage === 'en' ||
        next.resolvedLanguage === 'pt'
      ) {
        setResolvedLocale(next.resolvedLanguage);
        localeRef.current = next.resolvedLanguage;
      }
      if (next.whatsNew !== undefined) {
        setWhatsNewNotes(next.whatsNew);
      }
    }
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
          return { ok: false, error: tr('tts.toast.synthUnavailable') };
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

  // Keep <html lang>, <title>, and localStorage synced with active locale
  useEffect(() => {
    storeResolvedLocale(resolvedLocale);
    if (typeof document !== 'undefined') {
      document.documentElement.lang = resolvedLocale;
      document.title = translate(resolvedLocale, 'app.title');
    }
  }, [resolvedLocale]);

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
      const curLoc = localeRef.current;
      const ttsLoc = localeFromVoiceLanguage(tts.voiceLanguage, curLoc);
      const username = event.displayName || event.username || translate(ttsLoc, 'common.someone');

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
        const text = formatGiftTTS(
          username,
          event.giftName || translate(ttsLoc, 'common.aGift'),
          event.repeatCount || 1,
          ttsLoc
        );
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
          showToast(tr('update.upToDate'));
        }
      } else if (info.status === 'error') {
        setDownloadingUpdate(false);
        setInstallingUpdate(false);
        manualUpdateCheckRef.current = false;
        showToast(info.message || tr('update.downloadFailed'), 'error');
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
        setErrorBanner(err instanceof Error ? err.message : tr('app.boot.initError'));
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
        showToast(err instanceof Error ? err.message : tr('conn.saveSettingsFailed'), 'error');
        return false;
      }
    },
    [api, applyState, showToast]
  );

  const handleThemeChange = (pref: ThemePreference) => {
    setThemePref(pref);
    void updateSettings({ theme: pref });
  };

  const handleLanguageChange = (pref: LanguagePreference) => {
    setLanguagePref(pref);
    const nextResolved = resolveLanguagePreference(pref);
    setResolvedLocale(nextResolved);
    localeRef.current = nextResolved;
    void updateSettings({ language: pref });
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
        const msg = result.error || tr('conn.connectFailed');
        setErrorBanner(msg);
        showToast(msg, 'error');
      } else {
        showToast(tr('conn.connectedToast'));
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : tr('conn.connectFailed');
      setErrorBanner(msg);
      showToast(msg, 'error');
    }
  };

  const handleDisconnect = async () => {
    if (!api) return;
    try {
      const nextState = await api.disconnect();
      applyState(nextState);
      showToast(tr('conn.disconnectedToast'));
    } catch (err) {
      showToast(err instanceof Error ? err.message : tr('conn.disconnectFailed'), 'error');
    }
  };

  const handleSaveRules = async (
    rules: AlertRule[],
    toastMessage = tr('sounds.toast.rulesSaved')
  ): Promise<boolean> => {
    if (!api) return false;
    try {
      const nextState = await api.saveRules(rules);
      applyState(nextState);
      if (toastMessage) showToast(toastMessage);
      return true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : tr('sounds.toast.rulesFailed'), 'error');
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
        showToast(tr('sounds.toast.imported', { name: imported.name }));
      }
      return imported;
    } catch (err) {
      showToast(err instanceof Error ? err.message : tr('sounds.toast.importFailed'), 'error');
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
      title: tr('sounds.confirm.deleteSoundTitle'),
      message: tr('sounds.confirm.deleteSoundMessage', { name: sound.name }),
      acceptLabel: tr('sounds.confirm.deleteSoundAccept'),
      destructive: true
    });
    if (!confirmed) return;
    try {
      const res = await api.deleteSound(sound.id);
      if (!res?.ok) {
        showToast(res?.error || tr('sounds.toast.soundDeleteFailed'), 'error');
        return;
      }
      const fresh = await api.bootstrap();
      applyState(fresh);
      showToast(tr('sounds.toast.soundDeleted'));
    } catch (err) {
      showToast(err instanceof Error ? err.message : tr('sounds.toast.soundDeleteFailed'), 'error');
    }
  };

  const handlePreviewSound = async (soundId: string, ruleVolume = 1) => {
    const audio = audioRef.current;
    const curState = stateRef.current;
    const sound = resolveClientSound(soundId, curState?.sounds || [], localeRef.current);
    if (!audio || !sound) {
      showToast(tr('sounds.toast.soundMissing'), 'error');
      return;
    }
    try {
      const baseVolume = Math.max(0.25, Number(curState?.masterVolume ?? 0.8));
      await audio.preview(sound, baseVolume * Number(ruleVolume ?? 1));
      showToast(tr('sounds.toast.playing', { name: sound.name || '' }));
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : tr('sounds.toast.playFailed', { name: sound.name || '' }),
        'error'
      );
    }
  };

  const handleRefreshGifts = async () => {
    if (!api) return;
    try {
      const nextState = await api.refreshGifts();
      applyState(nextState);
      showToast(tr('sounds.toast.catalogUpdated', { count: nextState.gifts?.length || 0 }));
    } catch (err) {
      showToast(err instanceof Error ? err.message : tr('sounds.toast.catalogFailed'), 'error');
    }
  };

  const handleTestEvent = async (type: EventType) => {
    if (!api) return;
    const curState = stateRef.current;
    const curLoc = localeRef.current;
    const labels = getEventLabels(curLoc);
    const sampleRose = translate(curLoc, 'ov.jar.sampleRose');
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
          const giftName = firstSpecific.giftName || catalogGift?.name || sampleRose;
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
          showToast(tr('sounds.toast.testGiftSent', { name: giftName }));
          return;
        }
      }

      const res = await api.testEvent({
        type,
        giftId: type === 'gift' ? '5655' : '',
        giftName: type === 'gift' ? sampleRose : '',
        coins: type === 'gift' ? 1 : 0,
        repeatCount: type === 'like' ? 25 : 1,
        message: type === 'chat' ? tr('sounds.testChatSample') : ''
      });
      if (res?.state) applyState(res.state);
      showToast(tr('sounds.toast.testEventSent', { name: labels[type] }));
    } catch (err) {
      showToast(err instanceof Error ? err.message : tr('sounds.toast.testFailed'), 'error');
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
        showToast(tr('overlay.toast.studioOpened'));
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : tr('overlay.toast.studioFailed'), 'error');
    }
  };

  const handleCopyOverlayUrl = async () => {
    if (!api) return;
    try {
      await api.copyOverlayUrl();
      showToast(tr('overlay.toast.urlCopied'));
    } catch {
      showToast(tr('overlay.toast.copyFailed'), 'error');
    }
  };

  const handleOpenOverlayBrowser = async () => {
    if (!api) return;
    try {
      await api.openOverlay();
    } catch (err) {
      showToast(err instanceof Error ? err.message : tr('overlay.toast.openFailed'), 'error');
    }
  };

  const handleOpenJarStudio = async () => {
    if (!api) return;
    try {
      const res = await api.openJarStudio({ bg: 'green' });
      if (res?.error) {
        showToast(res.error, 'error');
      } else {
        showToast(tr('jar.toast.studioOpened'));
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : tr('jar.toast.studioFailed'), 'error');
    }
  };

  const handleCopyJarUrl = async () => {
    if (!api) return;
    try {
      await api.copyJarUrl();
      showToast(tr('jar.toast.urlCopied'));
    } catch {
      showToast(tr('jar.toast.copyFailed'), 'error');
    }
  };

  const handleOpenJarBrowser = async () => {
    if (!api) return;
    try {
      await api.openJar();
    } catch (err) {
      showToast(err instanceof Error ? err.message : tr('jar.toast.openFailed'), 'error');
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
          ? tr('jar.toast.testComboSent', { name: sample.giftName, count: sample.repeatCount })
          : tr('jar.toast.testGiftSent', { name: sample.giftName })
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : tr('jar.toast.testFailed'), 'error');
    }
  };

  const handleResetJar = async () => {
    if (!api) return;
    const confirmed = await confirmAction({
      title: tr('jar.confirm.resetTitle'),
      message: tr('jar.confirm.resetMessage'),
      acceptLabel: tr('jar.confirm.resetAccept'),
      destructive: true
    });
    if (!confirmed) return;
    try {
      const nextState = await api.resetJar();
      applyState(nextState);
      showToast(tr('jar.toast.resetDone'));
    } catch (err) {
      showToast(err instanceof Error ? err.message : tr('jar.toast.resetFailed'), 'error');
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
      showToast(tr('tts.toast.keySaved'));
      return true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : tr('tts.toast.keySaveFailed'), 'error');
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
        showToast(tr('tts.toast.keyValid'));
        return true;
      }
      const errMsg = res?.error || tr('tts.toast.keyInvalid');
      setFishKeyStatus({ status: 'invalid', message: errMsg, credit: null });
      showToast(errMsg, 'error');
      return false;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : tr('tts.toast.keyTestFailed');
      setFishKeyStatus({ status: 'invalid', message: errMsg, credit: null });
      showToast(errMsg, 'error');
      return false;
    }
  };

  const handleDeleteFishKey = async () => {
    if (!api) return;
    const confirmed = await confirmAction({
      title: tr('tts.confirm.deleteKeyTitle'),
      message: tr('tts.confirm.deleteKeyMessage'),
      acceptLabel: tr('tts.confirm.deleteKeyAccept'),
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
      showToast(tr('tts.toast.keyDeleted'));
    } catch (err) {
      showToast(err instanceof Error ? err.message : tr('tts.toast.keyDeleteFailed'), 'error');
    }
  };

  const handleClearFishCache = async (): Promise<boolean> => {
    ttsQueueRef.current?.clearAudioCache();
    if (!api?.fishClearCache) return true;
    try {
      await api.fishClearCache();
      showToast(tr('tts.toast.cacheCleared'));
      return true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : tr('tts.toast.cacheClearFailed'), 'error');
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
      showToast(err instanceof Error ? err.message : tr('tts.toast.audioUnlockFailed'), 'error');
      return;
    }
    const tts = curState.tts;
    const provider = getResolvedTtsProvider(tts);
    const voiceId = getResolvedVoiceId(tts);
    const ttsLoc = localeFromVoiceLanguage(tts.voiceLanguage, localeRef.current);
    if (provider === 'fish' && !curState.hasFishApiKey) {
      showToast(tr('tts.toast.fishFallbackLocal'), 'error');
    }
    queue.enqueue({
      text: translate(ttsLoc, 'tts.toast.testText'),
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
    showToast(tr('tts.toast.playingTest'));
  };

  const handleSkipTts = () => {
    ttsQueueRef.current?.skip();
    showToast(tr('tts.toast.skipped'));
  };

  const handleToggleMuteTts = () => {
    const queue = ttsQueueRef.current;
    if (!queue) return;
    if (queue.isMuted) {
      queue.mute(false);
      showToast(tr('tts.toast.resumed'));
    } else {
      queue.mute(true);
      showToast(tr('tts.toast.muted'));
    }
  };

  // TikTok QR Login / Logout
  const handleLoginTikTok = async () => {
    if (!api) return;
    try {
      const res = await api.loginTikTok();
      if (res?.canceled) return;
      if (!res?.ok) {
        showToast(res?.error || tr('conn.sessionLoginFailed'), 'error');
        return;
      }
      const fresh = await api.bootstrap();
      applyState(fresh);
      showToast(tr('conn.sessionSaved'));
    } catch (err) {
      showToast(err instanceof Error ? err.message : tr('conn.sessionLoginFailed'), 'error');
    }
  };

  const handleClearSession = async () => {
    if (!api) return;
    const confirmed = await confirmAction({
      title: tr('conn.clearSessionTitle'),
      message: tr('conn.clearSessionMessage'),
      acceptLabel: tr('conn.clearSessionAccept'),
      destructive: true
    });
    if (!confirmed) return;
    try {
      await api.logoutTikTok();
      await updateSettings({ clearSession: true }, tr('conn.sessionCleared'));
    } catch (err) {
      showToast(err instanceof Error ? err.message : tr('conn.sessionClearFailed'), 'error');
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
        showToast(res.error || tr('update.onlyInstalled'), 'info');
      }
    } catch (err) {
      manualUpdateCheckRef.current = false;
      showToast(err instanceof Error ? err.message : tr('update.checkFailed'), 'error');
    }
  };

  const handleDownloadUpdate = async () => {
    if (!api?.downloadUpdate) return;
    setDownloadingUpdate(true);
    try {
      const res = (await api.downloadUpdate()) as { ok?: boolean; error?: string } | null;
      if (res && res.ok === false) {
        setDownloadingUpdate(false);
        showToast(res.error || tr('update.downloadFailed'), 'error');
      }
    } catch (err) {
      setDownloadingUpdate(false);
      showToast(err instanceof Error ? err.message : tr('update.downloadFailed'), 'error');
    }
  };

  const handleInstallUpdate = async () => {
    if (!api?.installUpdate) return;
    setInstallingUpdate(true);
    try {
      const res = await api.installUpdate();
      if (res && res.ok === false) {
        setInstallingUpdate(false);
        showToast(res.error || tr('update.installFailed'), 'error');
      }
    } catch (err) {
      setInstallingUpdate(false);
      showToast(err instanceof Error ? err.message : tr('update.installFailed'), 'error');
    }
  };

  const conn = deriveConnectionUiState(state?.status, resolvedLocale);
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
      showToast(tr('conn.enterUsername'), 'error');
      usernameInputRef.current?.focus();
      return;
    }
    await handleConnect(cleaned);
  };

  const sidebarStatusSubtext = conn.isConnected
    ? state?.username
      ? `@${state.username}`
      : tr('conn.liveFallback')
    : conn.message || tr('conn.idleSubtext');

  return (
    <I18nProvider locale={resolvedLocale}>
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

      <aside class="app-sidebar" aria-label={tr('app.navAria')}>
        <div class="sidebar-inner">
          <div class="sidebar-brand">
            <img class="sidebar-logo" src="assets/logo.png" alt={tr('app.logoAlt')} />
            <div class="sidebar-brand-text">
              <span class="sidebar-brand-name">TikTato</span>
              <span class="sidebar-version">v{state?.appVersion || '2.3.0'}</span>
            </div>
          </div>

          <div class={`sidebar-status status-${conn.kind}`} aria-live="polite">
            <span class="sidebar-status-dot" aria-hidden="true" />
            <div class="sidebar-status-copy">
              <strong>{conn.label}</strong>
              <span>{sidebarStatusSubtext}</span>
            </div>
          </div>

          <nav class="sidebar-nav" role="tablist" aria-label={tr('app.sectionsAria')}>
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
                  <span class="nav-tab-label">{tr(tab.labelKey)}</span>
                </button>
              );
            })}
          </nav>

          <div class="sidebar-foot">
            <button
              class="sidebar-action"
              type="button"
              title={resolvedTheme === 'dark' ? tr('app.theme.toLightTitle') : tr('app.theme.toDarkTitle')}
              onClick={handleToggleSidebarTheme}
            >
              <Icon name={resolvedTheme === 'dark' ? 'sun' : 'moon'} />
              <span>{resolvedTheme === 'dark' ? tr('app.theme.toLight') : tr('app.theme.toDark')}</span>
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
              <span>{tr('app.settings')}</span>
            </button>

            <button
              class="sidebar-action"
              type="button"
              disabled={!state}
              onClick={() => setHelpOpen(true)}
            >
              <Icon name="help" />
              <span>{tr('app.help')}</span>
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
                  placeholder={tr('conn.usernamePlaceholder')}
                  maxLength={80}
                  aria-label={tr('conn.usernameAria')}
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
                  {conn.isConnecting
                    ? conn.isReconnecting
                      ? tr('conn.reconnecting')
                      : tr('conn.connecting')
                    : tr('conn.connect')}
                </button>
              )}
              {conn.canDisconnect && (
                <button
                  class="btn btn-ghost"
                  type="button"
                  onClick={() => void handleDisconnect()}
                >
                  {tr('conn.disconnect')}
                </button>
              )}
            </form>

            <div class="session-stats" aria-label={tr('conn.statsAria')}>
              <div class="stat-item" title={tr('conn.stat.viewersTitle')}>
                <Icon name="eye" className="icon-sm" />
                <strong>{formatNumber(state.status?.viewerCount || 0, resolvedLocale)}</strong>
                <span>{tr('conn.stat.viewers')}</span>
              </div>
              <span class="stat-sep" aria-hidden="true" />
              <div class="stat-item" title={tr('conn.stat.giftsTitle')}>
                <Icon name="gift" className="icon-sm" />
                <strong>{formatNumber(state.stats?.gifts ?? 0, resolvedLocale)}</strong>
                <span>{tr('conn.stat.gifts')}</span>
              </div>
              <span class="stat-sep" aria-hidden="true" />
              <div class="stat-item" title={tr('conn.stat.coinsTitle')}>
                <Icon name="coins" className="icon-sm" />
                <strong>{formatNumber(state.stats?.coins ?? 0, resolvedLocale)}</strong>
                <span>{tr('conn.stat.coins')}</span>
              </div>
              <span class="stat-sep" aria-hidden="true" />
              <div class="stat-item" title={tr('conn.stat.followsTitle')}>
                <Icon name="follow" className="icon-sm" />
                <strong>{formatNumber(state.stats?.follows ?? 0, resolvedLocale)}</strong>
                <span>{tr('conn.stat.follows')}</span>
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
                  aria-label={tr('conn.closeErrorAria')}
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
                      ? tr('update.readyTitle', { version: updateStatus.version })
                      : updateStatus.status === 'available'
                        ? tr('update.availableTitle', { version: updateStatus.version })
                        : updateStatus.status === 'downloading'
                          ? tr('update.downloadingTitle')
                          : tr('update.errorTitle')}
                  </strong>
                  <span>
                    {updateStatus.status === 'ready'
                      ? tr('update.readyBody')
                      : updateStatus.status === 'available'
                        ? tr('update.availableBody')
                        : updateStatus.status === 'downloading'
                          ? tr('update.downloadingBody', {
                              percent: Math.round(Number(updateStatus.percent || 0))
                            })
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
                      ? tr('update.downloadingBtn')
                      : updateStatus.status === 'error'
                        ? tr('update.retryBtn')
                        : tr('update.downloadBtn')}
                  </button>
                )}
                {updateStatus.status === 'ready' && (
                  <button
                    class="btn btn-success btn-sm"
                    type="button"
                    disabled={installingUpdate}
                    onClick={() => void handleInstallUpdate()}
                  >
                    {installingUpdate ? tr('update.installingBtn') : tr('update.restartBtn')}
                  </button>
                )}
                <button
                  class="icon-btn"
                  type="button"
                  title={tr('update.closeTitle')}
                  aria-label={tr('update.closeAria')}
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
              <h2>{tr('app.boot.noBridgeTitle')}</h2>
              <p>
                {tr('app.boot.noBridgeBodyPrefix')}
                <code>window.tiktato</code>
                {tr('app.boot.noBridgeBodyMid')}
                <code>npm start</code>
                {tr('app.boot.noBridgeBodySuffix')}
              </p>
            </section>
          ) : loading || !state ? (
            <section class="surface-box boot-state">
              <img class="boot-logo" src="assets/logo.png" alt="TikTato" />
              <h2>{tr('app.boot.loadingTitle')}</h2>
              <p>{tr('app.boot.loadingBody')}</p>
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
            languagePreference={languagePref}
            fishKeyStatus={fishKeyStatus}
            updateStatus={updateStatus}
            focusFishKey={focusFishInSettings}
            toast={settingsOpen && !pendingConfirm ? toast : null}
            onClose={() => {
              setSettingsOpen(false);
              setFocusFishInSettings(false);
            }}
            onThemeChange={handleThemeChange}
            onLanguageChange={handleLanguageChange}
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
                  err instanceof Error ? err.message : tr('conn.openDataFolderFailed'),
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
                showToast(tr('conn.enterUsernameTop'), 'error');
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
        title={pendingConfirm?.title || tr('common.confirmAction')}
        message={pendingConfirm?.message || ''}
        acceptLabel={pendingConfirm?.acceptLabel || tr('common.confirm')}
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
    </I18nProvider>
  );
}

if (typeof document !== 'undefined') {
  const rootEl = document.getElementById('root');
  if (rootEl) {
    render(<App />, rootEl);
  }
}
