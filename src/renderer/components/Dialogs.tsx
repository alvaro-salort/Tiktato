import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type {
  AppState,
  JarConfig,
  JarGiftFilterType,
  JarRanksOption,
  ReleaseNotes,
  SoundFile,
  ThemePreference,
  UpdateStatus
} from '../../shared/types';
import { BUILTIN_SOUNDS, clampNumber, formatBytes } from '../../shared/utils';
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
          aria-label="Cerrar"
          title="Cerrar"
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
  fishKeyStatus: FishKeyStatusState;
  updateStatus: UpdateStatus;
  focusFishKey?: boolean;
  toast?: ToastNotice | null;
  onClose: () => void;
  onThemeChange: (pref: ThemePreference) => void;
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
  fishKeyStatus,
  updateStatus,
  focusFishKey = false,
  toast,
  onClose,
  onThemeChange,
  onMasterVolumeChange,
  onPlayInDashboardChange,
  onToggleStreakRepeat,
  onSaveFishKey,
  onTestFishKey,
  onDeleteFishKey,
  onCheckUpdates,
  onOpenDataFolder
}: SettingsDialogProps) {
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
  const keyBadge = getFishKeyBadgeMeta(hasFishApiKey, fishKeyStatus);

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
      ? 'Buscando…'
      : updateStatus.status === 'available'
        ? `Versión ${updateStatus.version} disponible`
        : updateStatus.status === 'ready'
          ? `Versión ${updateStatus.version} lista`
          : updateStatus.status === 'not-available'
            ? 'TikTato está actualizado'
            : 'Buscar actualizaciones';

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Ajustes"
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
            Carpeta de datos
          </button>
          <div class="modal-foot-right">
            <button class="btn btn-primary btn-sm" type="button" onClick={onClose}>
              Cerrar
            </button>
          </div>
        </>
      }
    >
      <div class="segmented full" role="tablist" aria-label="Secciones de ajustes">
        <button
          type="button"
          class={`seg-btn ${activeTab === 'general' ? 'is-active' : ''}`}
          role="tab"
          aria-selected={activeTab === 'general'}
          onClick={() => setActiveTab('general')}
        >
          General
        </button>
        <button
          type="button"
          class={`seg-btn ${activeTab === 'integrations' ? 'is-active' : ''}`}
          role="tab"
          aria-selected={activeTab === 'integrations'}
          onClick={() => setActiveTab('integrations')}
        >
          Integraciones
        </button>
      </div>

      {activeTab === 'general' ? (
        <>
          <div class="modal-section">
            <span class="modal-section-title">Apariencia</span>
            <label class="field">
              <span class="field-label">Tema</span>
              <select
                id="themeSelect"
                value={themePreference}
                onChange={(e) => onThemeChange(e.currentTarget.value as ThemePreference)}
              >
                <option value="auto">Automático (oscuro de 20:00 a 07:00)</option>
                <option value="light">Claro</option>
                <option value="dark">Oscuro</option>
              </select>
            </label>
          </div>

          <div class="modal-divider" />

          <div class="modal-section">
            <span class="modal-section-title">Audio general</span>
            <label class="field">
              <span class="field-label">
                <span>Volumen maestro</span>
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
                  <strong>Reproducir alertas en esta ventana</strong>
                  <small>En OBS, desactívalo si el overlay ya reproduce audio.</small>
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
                  <strong>Repetir sonido en cada combo</strong>
                  <small>En rachas (ej. 10 rosas), suena en secuencia.</small>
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
              <span class="modal-section-title">Actualizaciones</span>
              <p class="field-hint">Versión instalada: v{state.appVersion || '2.2.0'}</p>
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
              <span class="modal-section-title">Fish Audio · API Key</span>
              <span class={keyBadge.className} title={keyBadge.title}>
                {keyBadge.text}
              </span>
            </div>

            {!encryptionAvailable ? (
              <div class="notice-warn">
                <Icon name="shield" className="icon-sm" />
                <span>
                  El cifrado del sistema no está disponible. La API Key se guarda localmente sin cifrado del sistema operativo.
                </span>
              </div>
            ) : (
              <p class="field-hint">Se guarda cifrada en este equipo.</p>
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
                      ? 'Pega otra clave para reemplazar…'
                      : 'Pega tu API Key de Fish Audio…'
                  }
                  aria-label="API Key de Fish Audio en Ajustes"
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
                  title={showKey ? 'Ocultar API Key' : 'Mostrar API Key'}
                  aria-label={showKey ? 'Ocultar API Key' : 'Mostrar API Key'}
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
                Guardar
              </button>
              <button
                class="btn btn-secondary btn-sm"
                type="button"
                disabled={!fishKeyInput.trim() && !hasFishApiKey}
                onClick={() => void handleTestKey()}
              >
                Probar
              </button>
              {hasFishApiKey && (
                <button
                  class="btn btn-danger-ghost btn-sm"
                  type="button"
                  onClick={() => void onDeleteFishKey()}
                >
                  Eliminar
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
  const [sessionId, setSessionId] = useState('');
  const [ttTargetIdc, setTtTargetIdc] = useState('');
  const [roomId, setRoomId] = useState('');

  const encryptionAvailable = state.encryptionAvailable !== false;
  const sessionText = state.hasSession
    ? encryptionAvailable
      ? 'Sesión guardada cifrada'
      : 'Sesión guardada (sin cifrado)'
    : 'Sin sesión guardada';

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
      title="Ayuda y conexión"
      titleId="helpDialogTitle"
      toast={toast}
      footer={
        <div class="modal-foot-right">
          <button class="btn btn-ghost btn-sm" type="button" onClick={onClose}>
            Cerrar
          </button>
          <button
            class="btn btn-primary btn-sm"
            type="button"
            onClick={() => void handleConnectNow()}
          >
            Conectar ahora
          </button>
        </div>
      }
    >
      <p class="dialog-text">
        La conexión anónima funciona para cualquier LIVE público. Para salas restringidas, inicia sesión con QR o introduce tu Room ID.
      </p>

      <div class="inline-row">
        <button
          class="btn btn-secondary btn-sm"
          type="button"
          onClick={() => void onLoginTikTok()}
        >
          Iniciar sesión con TikTok (QR)
        </button>
        <span class={`status-tag ${state.hasSession ? 'is-ok' : ''}`}>{sessionText}</span>
      </div>

      {!encryptionAvailable && (
        <div class="notice-warn">
          <Icon name="shield" className="icon-sm" />
          <span>
            El cifrado del sistema no está disponible; las cookies de sesión se guardan localmente sin cifrado del sistema operativo.
          </span>
        </div>
      )}

      <details class="advanced-details">
        <summary>Opciones manuales (sessionid / Room ID)</summary>
        <div class="details-body">
          <label class="field">
            <span class="field-label">sessionid</span>
            <input
              id="sessionId"
              type="password"
              autocomplete="off"
              placeholder={encryptionAvailable ? 'Se guarda cifrada' : 'Se guarda localmente'}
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
              placeholder="ej. useast1a"
              value={ttTargetIdc}
              onInput={(e) => setTtTargetIdc(e.currentTarget.value)}
            />
          </label>
          <label class="field">
            <span class="field-label">Room ID manual</span>
            <input
              id="roomId"
              type="text"
              autocomplete="off"
              placeholder="Ej. 7703967199593630471"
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
              Borrar sesión
            </button>
          </div>
        </div>
      </details>

      <div class="modal-list">
        <label class="setting-row">
          <span class="setting-copy">
            <strong>Conectar automáticamente al abrir TikTato</strong>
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
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Biblioteca de sonidos"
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
            Subir audio
          </button>
          <div class="modal-foot-right">
            <button class="btn btn-primary btn-sm" type="button" onClick={onClose}>
              Cerrar
            </button>
          </div>
        </>
      }
    >
      <div class="modal-section">
        <span class="modal-section-title">Sonidos incluidos</span>
        <div class="sound-lib-grid">
          {BUILTIN_SOUNDS.map((sound) => (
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
        <span class="modal-section-title">Tus archivos de sonido</span>
        {sounds.length === 0 ? (
          <div class="fish-voices-status">
            Sube archivos MP3, WAV, OGG, M4A, AAC o FLAC (máximo 30 MB por archivo).
          </div>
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
                  title={`Reproducir ${sound.name}`}
                  aria-label={`Reproducir ${sound.name}`}
                  onClick={() => void onPreviewSound(sound.id, 1)}
                >
                  <Icon name="play" className="icon-sm" />
                </button>
                <button
                  class="icon-btn icon-btn-danger"
                  type="button"
                  title={`Eliminar ${sound.name}`}
                  aria-label={`Eliminar ${sound.name}`}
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
      title="Personalizar frasco"
      titleId="jarDialogTitle"
      variant="wide"
      toast={toast}
      footer={
        <div class="modal-foot-right">
          <button class="btn btn-primary btn-sm" type="button" onClick={onClose}>
            Cerrar
          </button>
        </div>
      }
    >
      <div class="modal-section">
        <span class="modal-section-title">Dimensiones y posición</span>
        <div class="modal-grid-2">
          <label class="field">
            <span class="field-label">Escala general</span>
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
            <span class="field-label">Escala de regalos</span>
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
            <span class="field-label">Desplazamiento X (px)</span>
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
            <span class="field-label">Desplazamiento Y (px)</span>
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
        <span class="modal-section-title">Filtro, ranking y color</span>
        <div class="modal-grid-2">
          <label class="field">
            <span class="field-label">Aceptación de regalos</span>
            <select
              value={jar.giftType || 'allGifts'}
              onChange={(e) =>
                void onUpdateJar({ giftType: e.currentTarget.value as JarGiftFilterType })
              }
            >
              <option value="allGifts">Todos los regalos</option>
              <option value="minimumValue">Solo con valor mínimo</option>
              <option value="selectedGifts">Solo regalos específicos</option>
            </select>
          </label>

          <label class="field">
            <span class="field-label">Puestos en ranking</span>
            <select
              value={jar.numberOfRanks || 'top5'}
              onChange={(e) =>
                void onUpdateJar({ numberOfRanks: e.currentTarget.value as JarRanksOption })
              }
            >
              <option value="top3">Top 3</option>
              <option value="top5">Top 5</option>
              <option value="top10">Top 10</option>
            </select>
          </label>

          {jar.giftType === 'minimumValue' && (
            <label class="field">
              <span class="field-label">Valor mínimo (monedas)</span>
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
            <span class="field-label">Rotación ranking (seg)</span>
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
            <span class="field-label">Duración alerta (seg)</span>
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
            <span class="field-label">Color de acento</span>
            <div class="color-row">
              <input
                type="color"
                value={jar.accent || '#e83e5f'}
                aria-label="Color de acento del frasco"
                onChange={(e) => void onUpdateJar({ accent: e.currentTarget.value })}
              />
              <span class="color-hex mono">{(jar.accent || '#e83e5f').toUpperCase()}</span>
            </div>
          </label>
        </div>

        {jar.giftType === 'selectedGifts' && (
          <label class="field">
            <span class="field-label">Regalos permitidos (nombres o IDs separados por comas)</span>
            <input
              type="text"
              placeholder="Ej: Rosa, Galaxia, 5655"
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
            <strong>Mostrar contador acumulado de monedas</strong>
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
            <strong>Mostrar ranking rotativo de donantes</strong>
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
            <strong>Mostrar burbuja de alerta emergente</strong>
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
            <strong>Mostrar medallas de posición</strong>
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
  acceptLabel = 'Confirmar',
  destructive = true,
  onCancel,
  onAccept
}: ConfirmDialogProps) {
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
            Cancelar
          </button>
          <button
            class={`btn btn-sm ${destructive ? 'btn-danger-solid' : 'btn-primary'}`}
            type="button"
            onClick={onAccept}
          >
            {acceptLabel}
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
