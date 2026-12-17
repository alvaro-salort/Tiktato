import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type {
  AppState,
  JarConfig,
  JarGiftFilterType,
  JarRanksOption,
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
  size?: 'small' | 'default' | 'wide';
  toast?: ToastNotice | null;
  children: ComponentChildren;
}

function ModalDialog({
  open,
  onClose,
  title,
  titleId,
  describedBy,
  size = 'small',
  toast,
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

  return (
    <dialog
      ref={ref}
      class={`dialog ${size === 'small' ? 'dialog-small' : size === 'wide' ? 'dialog-wide' : ''}`}
      aria-labelledby={titleId}
      aria-describedby={describedBy}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) {
          onClose();
        }
      }}
    >
      {toast && (
        <div
          class={`toast toast-in-dialog is-visible ${toast.kind === 'error' ? 'is-error' : ''}`}
          role="alert"
          aria-live="assertive"
        >
          {toast.message}
        </div>
      )}
      <div class="dialog-head">
        <h2 id={titleId}>{title}</h2>
        <button
          class="icon-btn"
          type="button"
          aria-label="Cerrar"
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      </div>
      {children}
    </dialog>
  );
}

/* ───────────────── SettingsDialog (sin Ducking duplicado) ───────────────── */

export interface SettingsDialogProps {
  open: boolean;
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
  onSaveFishKey: (apiKey: string) => Promise<boolean>;
  onTestFishKey: (apiKey?: string) => Promise<boolean>;
  onDeleteFishKey: () => Promise<void>;
  onCheckUpdates: () => Promise<void>;
  onOpenDataFolder: () => Promise<void>;
}

export function SettingsDialog({
  open,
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
  onSaveFishKey,
  onTestFishKey,
  onDeleteFishKey,
  onCheckUpdates,
  onOpenDataFolder
}: SettingsDialogProps) {
  const [volPct, setVolPct] = useState(Math.round((state.masterVolume ?? 0.8) * 100));
  const [fishKeyInput, setFishKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const fishInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setVolPct(Math.round((state.masterVolume ?? 0.8) * 100));
  }, [state.masterVolume]);

  useEffect(() => {
    if (open && focusFishKey) {
      window.setTimeout(() => fishInputRef.current?.focus(), 40);
    }
  }, [open, focusFishKey]);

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
      ? 'Buscando actualizaciones…'
      : updateStatus.status === 'available'
        ? `Versión ${updateStatus.version} disponible`
        : updateStatus.status === 'ready'
          ? `Versión ${updateStatus.version} lista para instalar`
          : updateStatus.status === 'not-available'
            ? 'TikTato está actualizado'
            : 'Buscar actualizaciones';

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Ajustes de audio y aplicación"
      titleId="settingsDialogTitle"
      toast={toast}
    >
      <div class="section-label">Apariencia</div>
      <label class="field">
        <span>Tema de la interfaz</span>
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

      <div class="settings-divider" />

      <div class="section-label">Audio general</div>
      <label class="field">
        <span class="field-row">
          Volumen general <strong>{volPct}%</strong>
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

      <label class="checkline mt-2">
        <input
          id="playInDashboard"
          type="checkbox"
          checked={Boolean(state.playInDashboard)}
          onChange={(e) => onPlayInDashboardChange(e.currentTarget.checked)}
        />
        <span>Reproducir alertas también en esta ventana</span>
      </label>
      <p class="field-hint mt-1">
        En <strong>OBS Studio</strong>, desactívalo si el overlay ya reproduce audio para no
        escucharlo doble. En <strong>TikTok LIVE Studio</strong> (Chroma), mantenlo activado si
        capturas el audio de escritorio desde TikTato.
      </p>

      <div class="settings-divider" />

      <div class="fish-settings-section">
        <div class="fish-header-row">
          <div class="section-label">Fish Audio (TTS) · API Key</div>
          <span class={keyBadge.className} title={keyBadge.title}>
            {keyBadge.text}
          </span>
        </div>

        {!encryptionAvailable ? (
          <div class="notice-warn mt-1">
            <Icon name="shield" />
            <span>
              El cifrado del sistema no está disponible en este equipo. La API Key se guarda
              localmente sin cifrado del sistema operativo.
            </span>
          </div>
        ) : (
          <p class="field-hint mt-1">
            Tu API Key se guarda cifrada en este equipo. Puedes guardarla, probarla o eliminarla
            aquí.
          </p>
        )}

        <div class="fish-key-controls mt-2">
          <div class="fish-key-input-wrap">
            <input
              ref={fishInputRef}
              id="settingsFishApiKey"
              type={(showKey ? 'text' : 'password') as 'text'}
              autocomplete="off"
              placeholder={
                hasFishApiKey
                  ? 'API Key guardada (pega otra para reemplazar)…'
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
              <Icon name="eye" />
            </button>
          </div>
          <button
            class="btn btn-primary btn-small"
            type="button"
            disabled={!fishKeyInput.trim()}
            onClick={() => void handleSaveKey()}
          >
            Guardar
          </button>
          <button
            class="btn btn-secondary btn-small"
            type="button"
            disabled={!fishKeyInput.trim() && !hasFishApiKey}
            onClick={() => void handleTestKey()}
          >
            Probar
          </button>
          {hasFishApiKey && (
            <button
              class="btn btn-ghost btn-danger btn-small"
              type="button"
              onClick={() => void onDeleteFishKey()}
            >
              Eliminar
            </button>
          )}
        </div>
      </div>

      <div class="settings-divider" />

      <DiscordCard />

      <div class="settings-divider" />

      <div class="settings-updates-row">
        <div>
          <div class="section-label">Actualizaciones</div>
          <p class="field-hint">Versión instalada: v{state.appVersion || '2.1.0'}</p>
        </div>
        <button
          class="btn btn-secondary btn-small"
          type="button"
          disabled={checkingUpdate || updateStatus.status === 'checking'}
          onClick={() => void handleCheckUpdates()}
        >
          <Icon name="update" />
          {updateLabel}
        </button>
      </div>

      <div class="dialog-foot">
        <button
          class="btn btn-ghost"
          type="button"
          onClick={() => void onOpenDataFolder()}
        >
          Carpeta de datos
        </button>
        <button class="btn btn-primary" type="button" onClick={onClose}>
          Listo
        </button>
      </div>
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
      : 'Sesión guardada (sin cifrado del sistema)'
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
      title="Ayuda y conexión a TikTok LIVE"
      titleId="helpDialogTitle"
      toast={toast}
    >
      <p class="dialog-text">
        La conexión anónima funciona para cualquier LIVE público. Para salas con restricciones de
        región o edad, inicia sesión con QR o introduce tu Room ID.
      </p>

      <div class="dialog-actions">
        <button
          class="btn btn-secondary"
          type="button"
          onClick={() => void onLoginTikTok()}
        >
          Iniciar sesión con TikTok (QR)
        </button>
        <span class={`chip ${state.hasSession ? 'is-ok' : ''}`}>{sessionText}</span>
      </div>

      {!encryptionAvailable && (
        <div class="notice-warn mt-2">
          <Icon name="shield" />
          <span>
            El cifrado del sistema no está disponible en este equipo; las cookies de sesión se
            almacenan localmente sin cifrado del sistema operativo.
          </span>
        </div>
      )}

      <details class="advanced mt-3">
        <summary>Opciones manuales (sessionid / Room ID)</summary>
        <div class="details-body">
          <label class="field">
            <span>sessionid</span>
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
            <span>tt-target-idc</span>
            <input
              id="ttTargetIdc"
              autocomplete="off"
              placeholder="ej. useast1a"
              value={ttTargetIdc}
              onInput={(e) => setTtTargetIdc(e.currentTarget.value)}
            />
          </label>
          <label class="field">
            <span>Room ID manual</span>
            <input
              id="roomId"
              autocomplete="off"
              placeholder="Ej. 7703967199593630471"
              value={roomId}
              onInput={(e) => setRoomId(e.currentTarget.value)}
            />
          </label>
          <div class="inline-actions">
            <button
              class="btn btn-small btn-ghost btn-danger"
              type="button"
              onClick={() => void onClearSession()}
            >
              Borrar sesión
            </button>
          </div>
        </div>
      </details>

      <label class="checkline mt-3">
        <input
          id="autoConnect"
          type="checkbox"
          checked={Boolean(state.autoConnect)}
          onChange={(e) => onAutoConnectChange(e.currentTarget.checked)}
        />
        <span>Conectar automáticamente al abrir TikTato</span>
      </label>

      <div class="dialog-foot">
        <button class="btn btn-ghost" type="button" onClick={onClose}>
          Cerrar
        </button>
        <button
          class="btn btn-primary"
          type="button"
          onClick={() => void handleConnectNow()}
        >
          Conectar ahora
        </button>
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
      size="default"
      toast={toast}
    >
      <div class="section-label">Sonidos incluidos</div>
      <div class="sound-grid">
        {BUILTIN_SOUNDS.map((sound) => (
          <button
            key={sound.id}
            class="sound-card"
            type="button"
            onClick={() => void onPreviewSound(sound.id, 1)}
          >
            <span class="sound-emoji">
              <Icon name="music" />
            </span>
            <span class="sound-card-copy">
              <strong class="sound-name">{sound.name}</strong>
              <span class="sound-desc">{sound.description}</span>
            </span>
          </button>
        ))}
      </div>

      <div class="section-label mt-4">Tus archivos de sonido</div>
      {sounds.length === 0 ? (
        <div class="empty-state small">
          <span>Sube archivos MP3, WAV, OGG, M4A, AAC o FLAC. Máximo 30 MB por archivo.</span>
        </div>
      ) : (
        <div class="custom-sounds">
          {sounds.map((sound) => (
            <div key={sound.id} class="custom-sound">
              <span class="sound-emoji">
                <Icon name="music" />
              </span>
              <span class="sound-name" title={sound.name}>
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
                <Icon name="play" />
              </button>
              <button
                class="icon-btn icon-btn-danger"
                type="button"
                title={`Eliminar ${sound.name}`}
                aria-label={`Eliminar ${sound.name}`}
                onClick={() => void onDeleteSound(sound)}
              >
                <Icon name="trash" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div class="dialog-foot">
        <button
          class="btn btn-secondary"
          type="button"
          onClick={() => void onImportSound()}
        >
          <Icon name="upload" />
          Añadir sonido
        </button>
        <button class="btn btn-primary" type="button" onClick={onClose}>
          Listo
        </button>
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
      size="default"
      toast={toast}
    >
      <div class="settings-grid">
        <label class="field">
          <span>Escala general</span>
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
          <span>Escala de regalos</span>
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
          <span>Desplazamiento X (px)</span>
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
          <span>Desplazamiento Y (px)</span>
          <input
            type="number"
            step={5}
            value={jar.yOffset ?? 0}
            onChange={(e) =>
              void onUpdateJar({ yOffset: clampNumber(e.currentTarget.value, 0, -2000, 2000) })
            }
          />
        </label>

        <label class="field">
          <span>Aceptación de regalos</span>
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

        {jar.giftType === 'minimumValue' && (
          <label class="field">
            <span>Valor mínimo (monedas)</span>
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

        {jar.giftType === 'selectedGifts' && (
          <label class="field span-2">
            <span>Regalos permitidos (nombres o IDs separados por comas)</span>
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

        <label class="field">
          <span>Puestos en ranking</span>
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

        <label class="field">
          <span>Rotación ranking (seg)</span>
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
          <span>Duración alerta (seg)</span>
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
          <span>Color de acento</span>
          <div class="color-picker-row">
            <input
              type="color"
              value={jar.accent || '#e83e5f'}
              onChange={(e) => void onUpdateJar({ accent: e.currentTarget.value })}
            />
            <span class="color-hex">{(jar.accent || '#e83e5f').toUpperCase()}</span>
          </div>
        </label>

        <label class="checkline span-2">
          <input
            type="checkbox"
            checked={jar.showTotalCoins !== false}
            onChange={(e) => void onUpdateJar({ showTotalCoins: e.currentTarget.checked })}
          />
          <span>Mostrar contador acumulado de monedas</span>
        </label>

        <label class="checkline span-2">
          <input
            type="checkbox"
            checked={jar.displayLeaderboard !== false}
            onChange={(e) => void onUpdateJar({ displayLeaderboard: e.currentTarget.checked })}
          />
          <span>Mostrar ranking rotativo de donantes</span>
        </label>

        <label class="checkline span-2">
          <input
            type="checkbox"
            checked={jar.displayAlert !== false}
            onChange={(e) => void onUpdateJar({ displayAlert: e.currentTarget.checked })}
          />
          <span>Mostrar burbuja de alerta emergente</span>
        </label>

        <label class="checkline span-2">
          <input
            type="checkbox"
            checked={jar.displayRankBadges !== false}
            onChange={(e) => void onUpdateJar({ displayRankBadges: e.currentTarget.checked })}
          />
          <span>Mostrar medallas de posición</span>
        </label>
      </div>

      <div class="dialog-foot">
        <button class="btn btn-primary" type="button" onClick={onClose}>
          Listo
        </button>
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
  acceptLabel = 'Aceptar',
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
      size="small"
    >
      <p id="confirmDialogText" class="dialog-text">
        {message}
      </p>
      <div class="dialog-foot">
        <button
          ref={cancelRef}
          class="btn btn-ghost"
          type="button"
          onClick={onCancel}
        >
          Cancelar
        </button>
        <button
          class={`btn ${destructive ? 'btn-danger-solid' : 'btn-primary'}`}
          type="button"
          onClick={onAccept}
        >
          {acceptLabel}
        </button>
      </div>
    </ModalDialog>
  );
}
