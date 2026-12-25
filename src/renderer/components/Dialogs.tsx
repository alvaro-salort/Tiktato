import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { getLocalizedBuiltinSounds } from '../../shared/i18n';
import type {
  AppState,
  JarConfig,
  JarGiftFilterType,
  JarRanksOption,
  LanguagePreference,
  ReleaseNotes,
  SoundFile,
  ThemePreference,
  UpdateStatus
} from '../../shared/types';
import { clampNumber, formatBytes } from '../../shared/utils';
import { useI18n } from '../lib/i18n-context';
import { DiscordCard } from './DiscordCard';
import { Icon } from './Icons';
import { getFishKeyBadgeMeta, type FishKeyStatusState } from './TtsView';

export interface ToastNotice {
  message: string;
  kind: 'info' | 'error';
}

interface ModalDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  titleId: string;
  describedBy?: string;
  variant?: 'default' | 'wide' | 'settings' | 'whatsnew';
  toast?: ToastNotice | null;
  footer?: ComponentChildren;
  children: ComponentChildren;
}

function ModalDialog({
  open,
  onClose,
  title,
  titleId,
  describedBy,
  variant = 'default',
  toast,
  footer,
  children
}: ModalDialogProps) {
  const { t } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  if (!open) return null;

  const sizeClass =
    variant === 'wide'
      ? 'modal-wide'
      : variant === 'settings'
        ? 'modal-settings'
        : variant === 'whatsnew'
          ? 'modal-whatsnew'
          : '';

  return (
    <dialog
      ref={ref}
      class={`modal ${sizeClass}`}
      aria-labelledby={titleId}
      aria-describedby={describedBy}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        const dialog = ref.current;
        if (!dialog || e.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        const outside =
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom;
        if (outside || e.target === dialog) {
          onClose();
        }
      }}
    >
      <div class="modal-head">
        <h2 id={titleId}>{title}</h2>
        <button
          class="icon-btn"
          type="button"
          aria-label={t('common.close')}
          title={t('common.close')}
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      </div>
      {toast && (
        <div
          class={`toast toast-in-dialog ${toast.kind === 'error' ? 'is-error' : ''}`}
          role="alert"
          aria-live="assertive"
        >
          {toast.message}
        </div>
      )}
      <div class="modal-body">{children}</div>
      {footer && <div class="modal-foot">{footer}</div>}
    </dialog>
  );
}

/* ───────────────── SettingsDialog (General | Integraciones) ───────────────── */

export interface SettingsDialogProps {
  open: boolean;
  initialTab?: 'general' | 'integrations';
  state: AppState;
  themePreference: ThemePreference;
  languagePreference: LanguagePreference;
  fishKeyStatus: FishKeyStatusState;
  updateStatus: UpdateStatus;
  focusFishKey?: boolean;
  toast?: ToastNotice | null;
  onClose: () => void;
  onThemeChange: (pref: ThemePreference) => void;
  onLanguageChange: (pref: LanguagePreference) => void;
  onMasterVolumeChange: (volume: number) => void;
  onPlayInDashboardChange: (enabled: boolean) => void;
  onToggleStreakRepeat: (enabled: boolean) => void;
  onSaveFishKey: (apiKey: string) => Promise<boolean>;
  onTestFishKey: (apiKey?: string) => Promise<boolean>;
  onDeleteFishKey: () => Promise<void>;
  onCheckUpdates: () => Promise<void>;
  onOpenDataFolder: () => Promise<void>;
}

export function SettingsDialog({
  open,
  initialTab = 'general',
  state,
  themePreference,
  languagePreference,
  fishKeyStatus,
  updateStatus,
  focusFishKey = false,
  toast,
  onClose,
  onThemeChange,
  onLanguageChange,
  onMasterVolumeChange,
  onPlayInDashboardChange,
  onToggleStreakRepeat,
  onSaveFishKey,
  onTestFishKey,
  onDeleteFishKey,
  onCheckUpdates,
  onOpenDataFolder
}: SettingsDialogProps) {
  const { locale, t } = useI18n();
  const [activeTab, setActiveTab] = useState<'general' | 'integrations'>(initialTab);
  const [volPct, setVolPct] = useState(Math.round((state.masterVolume ?? 0.8) * 100));
  const [fishKeyInput, setFishKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const fishInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setActiveTab(focusFishKey ? 'integrations' : initialTab);
    }
  }, [open, initialTab, focusFishKey]);

  useEffect(() => {
    setVolPct(Math.round((state.masterVolume ?? 0.8) * 100));
  }, [state.masterVolume]);

  useEffect(() => {
    if (open && focusFishKey && activeTab === 'integrations') {
      window.setTimeout(() => fishInputRef.current?.focus(), 40);
    }
  }, [open, focusFishKey, activeTab]);

  const hasFishApiKey = Boolean(state.hasFishApiKey);
  const encryptionAvailable = state.encryptionAvailable !== false;
  const keyBadge = getFishKeyBadgeMeta(hasFishApiKey, fishKeyStatus, locale);

  const handleSaveKey = async () => {
    const raw = fishKeyInput.trim();
    if (!raw) return;
    const ok = await onSaveFishKey(raw);
    if (ok) {
      setFishKeyInput('');
      setShowKey(false);
    }
  };

  const handleTestKey = async () => {
    const typed = fishKeyInput.trim();
    const ok = await onTestFishKey(typed || undefined);
    if (ok && typed) {
      setFishKeyInput('');
      setShowKey(false);
    }
  };

  const handleCheckUpdates = async () => {
    setCheckingUpdate(true);
    try {
      await onCheckUpdates();
    } finally {
      setCheckingUpdate(false);
    }
  };

  const updateLabel =
    checkingUpdate || updateStatus.status === 'checking'
      ? t('update.checking')
      : updateStatus.status === 'available'
        ? t('update.availableShort', { version: updateStatus.version })
        : updateStatus.status === 'ready'
          ? t('update.readyShort', { version: updateStatus.version })
          : updateStatus.status === 'not-available'
            ? t('update.upToDate')
            : t('update.checkBtn');

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={t('settings.title')}
      titleId="settingsDialogTitle"
      variant="settings"
      toast={toast}
      footer={
        <>
          <button
            class="btn btn-ghost btn-sm"
            type="button"
            onClick={() => void onOpenDataFolder()}
          >
            <Icon name="folder" className="icon-sm" />
            {t('settings.dataFolder')}
          </button>
          <div class="modal-foot-right">
            <button class="btn btn-primary btn-sm" type="button" onClick={onClose}>
              {t('common.close')}
            </button>
          </div>
        </>
      }
    >
      <div class="segmented full" role="tablist" aria-label={t('settings.tabsAria')}>
        <button
          type="button"
          class={`seg-btn ${activeTab === 'general' ? 'is-active' : ''}`}
          role="tab"
          aria-selected={activeTab === 'general'}
          onClick={() => setActiveTab('general')}
        >
          {t('settings.tab.general')}
        </button>
        <button
          type="button"
          class={`seg-btn ${activeTab === 'integrations' ? 'is-active' : ''}`}
          role="tab"
          aria-selected={activeTab === 'integrations'}
          onClick={() => setActiveTab('integrations')}
        >
          {t('settings.tab.integrations')}
        </button>
      </div>

      {activeTab === 'general' ? (
        <>
          <div class="modal-section">
            <span class="modal-section-title">{t('settings.appearance')}</span>
            <div class="modal-grid-2">
              <label class="field">
                <span class="field-label">{t('settings.themeLabel')}</span>
                <select
                  id="themeSelect"
                  value={themePreference}
                  onChange={(e) => onThemeChange(e.currentTarget.value as ThemePreference)}
                >
                  <option value="auto">{t('settings.themeAuto')}</option>
                  <option value="light">{t('settings.themeLight')}</option>
                  <option value="dark">{t('settings.themeDark')}</option>
                </select>
              </label>

              <label class="field">
                <span class="field-label">{t('settings.languageLabel')}</span>
                <select
                  id="languageSelect"
                  value={languagePreference}
                  onChange={(e) => onLanguageChange(e.currentTarget.value as LanguagePreference)}
                >
                  <option value="auto">{t('settings.languageAuto')}</option>
                  <option value="es">{t('settings.languageEs')}</option>
                  <option value="en">{t('settings.languageEn')}</option>
                  <option value="pt">{t('settings.languagePt')}</option>
                </select>
              </label>
            </div>
          </div>

          <div class="modal-divider" />

          <div class="modal-section">
            <span class="modal-section-title">{t('settings.audioGeneral')}</span>
            <label class="field">
              <span class="field-label">
                <span>{t('settings.masterVolume')}</span>
                <strong>{volPct}%</strong>
              </span>
              <input
                id="masterVolume"
                type="range"
                min={0}
                max={100}
                step={1}
                value={volPct}
                onInput={(e) => setVolPct(Number(e.currentTarget.value))}
                onChange={(e) => onMasterVolumeChange(Number(e.currentTarget.value) / 100)}
              />
            </label>

            <div class="modal-list">
              <label class="setting-row">
                <span class="setting-copy">
                  <strong>{t('settings.playInDashboard')}</strong>
                  <small>{t('settings.playInDashboardHint')}</small>
                </span>
                <span class="switch">
                  <input
                    id="playInDashboard"
                    type="checkbox"
                    checked={Boolean(state.playInDashboard)}
                    onChange={(e) => onPlayInDashboardChange(e.currentTarget.checked)}
                  />
                  <span />
                </span>
              </label>

              <label class="setting-row">
                <span class="setting-copy">
                  <strong>{t('settings.repeatStreak')}</strong>
                  <small>{t('settings.repeatStreakHint')}</small>
                </span>
                <span class="switch">
                  <input
                    id="soundsPlayEveryStreak"
                    type="checkbox"
                    checked={state.soundsPlayEveryStreak !== false}
                    onChange={(e) => onToggleStreakRepeat(e.currentTarget.checked)}
                  />
                  <span />
                </span>
              </label>
            </div>
          </div>

          <div class="modal-divider" />

          <div class="modal-section-row">
            <div>
              <span class="modal-section-title">{t('settings.updates')}</span>
              <p class="field-hint">
                {t('settings.installedVersion', { version: state.appVersion || '2.3.0' })}
              </p>
            </div>
            <button
              class="btn btn-ghost btn-sm"
              type="button"
              disabled={checkingUpdate || updateStatus.status === 'checking'}
              onClick={() => void handleCheckUpdates()}
            >
              <Icon name="update" className="icon-sm" />
              {updateLabel}
            </button>
          </div>
        </>
      ) : (
        <>
          <DiscordCard />

          <div class="modal-divider" />

          <div class="modal-section">
            <div class="modal-section-row">
              <span class="modal-section-title">{t('settings.fishKeyTitle')}</span>
              <span class={keyBadge.className} title={keyBadge.title}>
                {keyBadge.text}
              </span>
            </div>

            {!encryptionAvailable ? (
              <div class="notice-warn">
                <Icon name="shield" className="icon-sm" />
                <span>{t('settings.fishNoEncryption')}</span>
              </div>
            ) : (
              <p class="field-hint">{t('tts.fish.encryptedHint')}</p>
            )}

            <div class="fish-key-controls">
              <div class="fish-key-input-wrap">
                <input
                  ref={fishInputRef}
                  id="settingsFishApiKey"
                  type={(showKey ? 'text' : 'password') as 'text'}
                  autocomplete="off"
                  placeholder={
                    hasFishApiKey
                      ? t('tts.fish.apiKeyReplacePlaceholder')
                      : t('tts.fish.apiKeyPlaceholder')
                  }
                  aria-label={t('settings.fishKeyAria')}
                  value={fishKeyInput}
                  onInput={(e) => setFishKeyInput(e.currentTarget.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleSaveKey();
                    }
                  }}
                />
                <button
                  class="icon-btn"
                  type="button"
                  title={showKey ? t('tts.fish.hideKey') : t('tts.fish.showKey')}
                  aria-label={showKey ? t('tts.fish.hideKey') : t('tts.fish.showKey')}
                  onClick={() => setShowKey((prev) => !prev)}
                >
                  <Icon name="eye" className="icon-sm" />
                </button>
              </div>
              <button
                class="btn btn-primary btn-sm"
                type="button"
                disabled={!fishKeyInput.trim()}
                onClick={() => void handleSaveKey()}
              >
                {t('common.save')}
              </button>
              <button
                class="btn btn-secondary btn-sm"
                type="button"
                disabled={!fishKeyInput.trim() && !hasFishApiKey}
                onClick={() => void handleTestKey()}
              >
                {t('common.test')}
              </button>
              {hasFishApiKey && (
                <button
                  class="btn btn-danger-ghost btn-sm"
                  type="button"
                  onClick={() => void onDeleteFishKey()}
                >
                  {t('common.delete')}
                </button>
              )}
            </div>
          </div>
        </>
      )}
    </ModalDialog>
  );
}

/* ───────────────── HelpConnectDialog ───────────────── */

export interface HelpConnectDialogProps {
  open: boolean;
  state: AppState;
  toast?: ToastNotice | null;
  onClose: () => void;
  onLoginTikTok: () => Promise<void>;
  onClearSession: () => Promise<void>;
  onAutoConnectChange: (enabled: boolean) => void;
  onConnectWithAdvanced: (opts: {
    sessionId: string;
    ttTargetIdc: string;
    roomId: string;
  }) => Promise<void>;
}

export function HelpConnectDialog({
  open,
  state,
  toast,
  onClose,
  onLoginTikTok,
  onClearSession,
  onAutoConnectChange,
  onConnectWithAdvanced
}: HelpConnectDialogProps) {
  const { t } = useI18n();
  const [sessionId, setSessionId] = useState('');
  const [ttTargetIdc, setTtTargetIdc] = useState('');
  const [roomId, setRoomId] = useState('');

  const encryptionAvailable = state.encryptionAvailable !== false;
  const sessionText = state.hasSession
    ? encryptionAvailable
      ? t('help.sessionEncrypted')
      : t('help.sessionLocal')
    : t('help.sessionNone');

  const handleConnectNow = async () => {
    const payload = {
      sessionId: sessionId.trim(),
      ttTargetIdc: ttTargetIdc.trim(),
      roomId: roomId.trim()
    };
    setSessionId('');
    onClose();
    await onConnectWithAdvanced(payload);
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={t('help.title')}
      titleId="helpDialogTitle"
      toast={toast}
      footer={
        <div class="modal-foot-right">
          <button class="btn btn-ghost btn-sm" type="button" onClick={onClose}>
            {t('common.close')}
          </button>
          <button
            class="btn btn-primary btn-sm"
            type="button"
            onClick={() => void handleConnectNow()}
          >
            {t('help.connectNow')}
          </button>
        </div>
      }
    >
      <p class="dialog-text">{t('help.intro')}</p>

      <div class="inline-row">
        <button
          class="btn btn-secondary btn-sm"
          type="button"
          onClick={() => void onLoginTikTok()}
        >
          {t('help.loginQr')}
        </button>
        <span class={`status-tag ${state.hasSession ? 'is-ok' : ''}`}>{sessionText}</span>
      </div>

      {!encryptionAvailable && (
        <div class="notice-warn">
          <Icon name="shield" className="icon-sm" />
          <span>{t('help.noEncryption')}</span>
        </div>
      )}

      <details class="advanced-details">
        <summary>{t('help.manualSummary')}</summary>
        <div class="details-body">
          <label class="field">
            <span class="field-label">sessionid</span>
            <input
              id="sessionId"
              type="password"
              autocomplete="off"
              placeholder={encryptionAvailable ? t('help.saveEncrypted') : t('help.saveLocal')}
              value={sessionId}
              onInput={(e) => setSessionId(e.currentTarget.value)}
            />
          </label>
          <label class="field">
            <span class="field-label">tt-target-idc</span>
            <input
              id="ttTargetIdc"
              type="text"
              autocomplete="off"
              placeholder={t('help.idcPlaceholder')}
              value={ttTargetIdc}
              onInput={(e) => setTtTargetIdc(e.currentTarget.value)}
            />
          </label>
          <label class="field">
            <span class="field-label">{t('help.manualRoomId')}</span>
            <input
              id="roomId"
              type="text"
              autocomplete="off"
              placeholder={t('help.roomIdPlaceholder')}
              value={roomId}
              onInput={(e) => setRoomId(e.currentTarget.value)}
            />
          </label>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              class="btn btn-danger-ghost btn-sm"
              type="button"
              onClick={() => void onClearSession()}
            >
              {t('conn.clearSessionAccept')}
            </button>
          </div>
        </div>
      </details>

      <div class="modal-list">
        <label class="setting-row">
          <span class="setting-copy">
            <strong>{t('help.autoConnect')}</strong>
          </span>
          <span class="switch">
            <input
              id="autoConnect"
              type="checkbox"
              checked={Boolean(state.autoConnect)}
              onChange={(e) => onAutoConnectChange(e.currentTarget.checked)}
            />
            <span />
          </span>
        </label>
      </div>

      <div class="modal-divider" />

      <div class="modal-section-row">
        <span class="field-hint">{t('help.githubLabel')}</span>
        <a
          class="fish-ext-link"
          href="https://github.com/alvaro-salort/Tiktato"
          target="_blank"
          rel="noopener noreferrer"
        >
          <Icon name="star" className="icon-sm" />
          {t('help.githubLink')}
          <Icon name="external" className="icon-sm" />
        </a>
      </div>
    </ModalDialog>
  );
}

/* ───────────────── SoundsLibraryDialog ───────────────── */

export interface SoundsLibraryDialogProps {
  open: boolean;
  sounds: readonly SoundFile[];
  toast?: ToastNotice | null;
  onClose: () => void;
  onPreviewSound: (soundId: string, volume?: number) => Promise<void>;
  onImportSound: () => Promise<SoundFile | null>;
  onDeleteSound: (sound: SoundFile) => Promise<void>;
}

export function SoundsLibraryDialog({
  open,
  sounds,
  toast,
  onClose,
  onPreviewSound,
  onImportSound,
  onDeleteSound
}: SoundsLibraryDialogProps) {
  const { locale, t } = useI18n();
  const builtins = getLocalizedBuiltinSounds(locale);
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={t('lib.title')}
      titleId="soundsDialogTitle"
      variant="wide"
      toast={toast}
      footer={
        <>
          <button
            class="btn btn-secondary btn-sm"
            type="button"
            onClick={() => void onImportSound()}
          >
            <Icon name="upload" className="icon-sm" />
            {t('sounds.uploadAudio')}
          </button>
          <div class="modal-foot-right">
            <button class="btn btn-primary btn-sm" type="button" onClick={onClose}>
              {t('common.close')}
            </button>
          </div>
        </>
      }
    >
      <div class="modal-section">
        <span class="modal-section-title">{t('lib.builtinTitle')}</span>
        <div class="sound-lib-grid">
          {builtins.map((sound) => (
            <button
              key={sound.id}
              class="sound-lib-item"
              type="button"
              onClick={() => void onPreviewSound(sound.id, 1)}
            >
              <span class="rule-icon">
                <Icon name="music" className="icon-sm" />
              </span>
              <span class="sound-lib-copy">
                <strong>{sound.name}</strong>
                <small>{sound.description}</small>
              </span>
            </button>
          ))}
        </div>
      </div>

      <div class="modal-section">
        <span class="modal-section-title">{t('lib.customTitle')}</span>
        {sounds.length === 0 ? (
          <div class="fish-voices-status">{t('lib.emptyHint')}</div>
        ) : (
          <div class="custom-sounds-list">
            {sounds.map((sound) => (
              <div key={sound.id} class="custom-sound-row">
                <span class="rule-icon">
                  <Icon name="music" className="icon-sm" />
                </span>
                <span title={sound.name} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 700 }}>
                  {sound.name}
                </span>
                <span class="sound-size">{formatBytes(sound.size)}</span>
                <button
                  class="icon-btn"
                  type="button"
                  title={t('lib.playAria', { name: sound.name })}
                  aria-label={t('lib.playAria', { name: sound.name })}
                  onClick={() => void onPreviewSound(sound.id, 1)}
                >
                  <Icon name="play" className="icon-sm" />
                </button>
                <button
                  class="icon-btn icon-btn-danger"
                  type="button"
                  title={t('lib.deleteAria', { name: sound.name })}
                  aria-label={t('lib.deleteAria', { name: sound.name })}
                  onClick={() => void onDeleteSound(sound)}
                >
                  <Icon name="trash" className="icon-sm" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </ModalDialog>
  );
}

/* ───────────────── JarSettingsDialog ───────────────── */

export interface JarSettingsDialogProps {
  open: boolean;
  jar: JarConfig;
  toast?: ToastNotice | null;
  onClose: () => void;
  onUpdateJar: (patch: Partial<JarConfig>) => Promise<boolean>;
}

export function JarSettingsDialog({
  open,
  jar,
  toast,
  onClose,
  onUpdateJar
}: JarSettingsDialogProps) {
  const { t } = useI18n();
  const [selectedGiftsDraft, setSelectedGiftsDraft] = useState(
    (jar.selectedGifts || []).join(', ')
  );

  useEffect(() => {
    setSelectedGiftsDraft((jar.selectedGifts || []).join(', '));
  }, [jar.selectedGifts]);

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={t('jarSettings.title')}
      titleId="jarDialogTitle"
      variant="wide"
      toast={toast}
      footer={
        <div class="modal-foot-right">
          <button class="btn btn-primary btn-sm" type="button" onClick={onClose}>
            {t('common.close')}
          </button>
        </div>
      }
    >
      <div class="modal-section">
        <span class="modal-section-title">{t('jarSettings.dimensions')}</span>
        <div class="modal-grid-2">
          <label class="field">
            <span class="field-label">{t('jarSettings.scale')}</span>
            <input
              type="number"
              min={0.2}
              max={3}
              step={0.05}
              value={jar.scale ?? 1}
              onChange={(e) =>
                void onUpdateJar({ scale: clampNumber(e.currentTarget.value, 1, 0.2, 3) })
              }
            />
          </label>

          <label class="field">
            <span class="field-label">{t('jarSettings.giftScale')}</span>
            <input
              type="number"
              min={0.2}
              max={3}
              step={0.05}
              value={jar.giftScale ?? 1}
              onChange={(e) =>
                void onUpdateJar({ giftScale: clampNumber(e.currentTarget.value, 1, 0.2, 3) })
              }
            />
          </label>

          <label class="field">
            <span class="field-label">{t('jarSettings.xOffset')}</span>
            <input
              type="number"
              step={5}
              value={jar.xOffset ?? 0}
              onChange={(e) =>
                void onUpdateJar({ xOffset: clampNumber(e.currentTarget.value, 0, -2000, 2000) })
              }
            />
          </label>

          <label class="field">
            <span class="field-label">{t('jarSettings.yOffset')}</span>
            <input
              type="number"
              step={5}
              value={jar.yOffset ?? 0}
              onChange={(e) =>
                void onUpdateJar({ yOffset: clampNumber(e.currentTarget.value, 0, -2000, 2000) })
              }
            />
          </label>
        </div>
      </div>

      <div class="modal-section">
        <span class="modal-section-title">{t('jarSettings.filtersTitle')}</span>
        <div class="modal-grid-2">
          <label class="field">
            <span class="field-label">{t('jarSettings.giftType')}</span>
            <select
              value={jar.giftType || 'allGifts'}
              onChange={(e) =>
                void onUpdateJar({ giftType: e.currentTarget.value as JarGiftFilterType })
              }
            >
              <option value="allGifts">{t('jarSettings.allGifts')}</option>
              <option value="minimumValue">{t('jarSettings.minimumValue')}</option>
              <option value="selectedGifts">{t('jarSettings.selectedGifts')}</option>
            </select>
          </label>

          <label class="field">
            <span class="field-label">{t('jarSettings.ranks')}</span>
            <select
              value={jar.numberOfRanks || 'top5'}
              onChange={(e) =>
                void onUpdateJar({ numberOfRanks: e.currentTarget.value as JarRanksOption })
              }
            >
              <option value="top3">{t('jarSettings.top3')}</option>
              <option value="top5">{t('jarSettings.top5')}</option>
              <option value="top10">{t('jarSettings.top10')}</option>
            </select>
          </label>

          {jar.giftType === 'minimumValue' && (
            <label class="field">
              <span class="field-label">{t('jarSettings.minValueCoins')}</span>
              <input
                type="number"
                min={1}
                step={1}
                value={jar.minimumValue ?? 1}
                onChange={(e) =>
                  void onUpdateJar({
                    minimumValue: Math.round(clampNumber(e.currentTarget.value, 1, 1, 1_000_000))
                  })
                }
              />
            </label>
          )}

          <label class="field">
            <span class="field-label">{t('jarSettings.leaderboardDuration')}</span>
            <input
              type="number"
              min={2}
              max={60}
              step={1}
              value={jar.leaderboardDuration ?? 5}
              onChange={(e) =>
                void onUpdateJar({
                  leaderboardDuration: Math.round(clampNumber(e.currentTarget.value, 5, 2, 60))
                })
              }
            />
          </label>

          <label class="field">
            <span class="field-label">{t('jarSettings.alertDuration')}</span>
            <input
              type="number"
              min={2}
              max={60}
              step={1}
              value={jar.alertDuration ?? 5}
              onChange={(e) =>
                void onUpdateJar({
                  alertDuration: Math.round(clampNumber(e.currentTarget.value, 5, 2, 60))
                })
              }
            />
          </label>

          <label class="field">
            <span class="field-label">{t('overlay.accentColor')}</span>
            <div class="color-row">
              <input
                type="color"
                value={jar.accent || '#e83e5f'}
                aria-label={t('jarSettings.accentAria')}
                onChange={(e) => void onUpdateJar({ accent: e.currentTarget.value })}
              />
              <span class="color-hex mono">{(jar.accent || '#e83e5f').toUpperCase()}</span>
            </div>
          </label>
        </div>

        {jar.giftType === 'selectedGifts' && (
          <label class="field">
            <span class="field-label">{t('jarSettings.selectedGiftsLabel')}</span>
            <input
              type="text"
              placeholder={t('jarSettings.selectedGiftsPlaceholder')}
              value={selectedGiftsDraft}
              onInput={(e) => setSelectedGiftsDraft(e.currentTarget.value)}
              onBlur={() => {
                const list = selectedGiftsDraft
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean);
                void onUpdateJar({ selectedGifts: list });
              }}
            />
          </label>
        )}
      </div>

      <div class="modal-list">
        <label class="setting-row">
          <span class="setting-copy">
            <strong>{t('jarSettings.showTotalCoins')}</strong>
          </span>
          <span class="switch">
            <input
              type="checkbox"
              checked={jar.showTotalCoins !== false}
              onChange={(e) => void onUpdateJar({ showTotalCoins: e.currentTarget.checked })}
            />
            <span />
          </span>
        </label>

        <label class="setting-row">
          <span class="setting-copy">
            <strong>{t('jarSettings.displayLeaderboard')}</strong>
          </span>
          <span class="switch">
            <input
              type="checkbox"
              checked={jar.displayLeaderboard !== false}
              onChange={(e) => void onUpdateJar({ displayLeaderboard: e.currentTarget.checked })}
            />
            <span />
          </span>
        </label>

        <label class="setting-row">
          <span class="setting-copy">
            <strong>{t('jarSettings.displayAlert')}</strong>
          </span>
          <span class="switch">
            <input
              type="checkbox"
              checked={jar.displayAlert !== false}
              onChange={(e) => void onUpdateJar({ displayAlert: e.currentTarget.checked })}
            />
            <span />
          </span>
        </label>

        <label class="setting-row">
          <span class="setting-copy">
            <strong>{t('jarSettings.displayRankBadges')}</strong>
          </span>
          <span class="switch">
            <input
              type="checkbox"
              checked={jar.displayRankBadges !== false}
              onChange={(e) => void onUpdateJar({ displayRankBadges: e.currentTarget.checked })}
            />
            <span />
          </span>
        </label>
      </div>
    </ModalDialog>
  );
}

/* ───────────────── ConfirmDialog ───────────────── */

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  acceptLabel?: string;
  destructive?: boolean;
  onCancel: () => void;
  onAccept: () => void;
}

export function ConfirmDialog({
  open,
  title,
  message,
  acceptLabel,
  destructive = true,
  onCancel,
  onAccept
}: ConfirmDialogProps) {
  const { t } = useI18n();
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) {
      window.setTimeout(() => cancelRef.current?.focus(), 20);
    }
  }, [open]);

  return (
    <ModalDialog
      open={open}
      onClose={onCancel}
      title={title}
      titleId="confirmDialogTitle"
      describedBy="confirmDialogText"
      footer={
        <div class="modal-foot-right">
          <button ref={cancelRef} class="btn btn-ghost btn-sm" type="button" onClick={onCancel}>
            {t('common.cancel')}
          </button>
          <button
            class={`btn btn-sm ${destructive ? 'btn-danger-solid' : 'btn-primary'}`}
            type="button"
            onClick={onAccept}
          >
            {acceptLabel || t('common.confirm')}
          </button>
        </div>
      }
    >
      <p id="confirmDialogText" class="dialog-text">
        {message}
      </p>
    </ModalDialog>
  );
}

/* ───────────────── WhatsNewDialog (post-actualización) ───────────────── */

export interface WhatsNewDialogProps {
  open: boolean;
  notes: ReleaseNotes | null;
  onClose: () => void;
}

export function WhatsNewDialog({ open, notes, onClose }: WhatsNewDialogProps) {
  if (!notes) return null;
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={notes.title}
      titleId="whatsNewDialogTitle"
      variant="whatsnew"
    >
      <div class="whatsnew-list">
        {notes.items.map((item) => (
          <div key={item.label} class="whatsnew-item">
            <strong>{item.label}</strong>
            <p>{item.text}</p>
          </div>
        ))}
      </div>
    </ModalDialog>
  );
}
