import { useEffect, useState } from 'preact/hooks';
import type { DiscordActionResult } from '../../shared/ipc';
import type { DiscordStatus } from '../../shared/types';

const EMPTY: DiscordStatus = {
  connected: false,
  enabled: true,
  channelName: '',
  message: '',
  mentionEveryone: false,
  defaultMessage: '¡{usuario} está en vivo en TikTok! {url}'
};

export function DiscordCard() {
  const api = window.tiktato;
  const [status, setStatus] = useState<DiscordStatus>(EMPTY);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [manual, setManual] = useState(false);
  const [webhook, setWebhook] = useState('');

  useEffect(() => {
    if (!api) return undefined;
    void api.discordStatus().then((s) => {
      setStatus(s);
      setMessage(s.message);
    });
    return api.onDiscordStatus((s) => setStatus(s));
  }, []);

  const run = async (action: () => Promise<DiscordActionResult>, okNote = ''): Promise<boolean> => {
    setBusy(true);
    setNote('');
    try {
      const result = await action();
      setStatus(result.status);
      setNote(result.ok ? okNote : result.error || 'Algo salió mal.');
      return result.ok;
    } catch {
      setNote('Algo salió mal. Inténtalo de nuevo.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (!api) return null;

  const saveMessage = (): void => {
    if (message !== status.message) void run(() => api.discordSetOptions({ message }));
  };

  const channelLabel = status.channelName
    ? `#${status.channelName.replace(/^#/, '')}`
    : 'tu canal de Discord';

  return (
    <div class="modal-section">
      <div class="modal-section-row">
        <span class="modal-section-title">Avisos en Discord</span>
        <span class={`status-tag ${status.connected ? 'is-ok' : ''}`}>
          {status.connected ? 'Conectado' : 'Sin conectar'}
        </span>
      </div>

      {!status.connected ? (
        <>
          <div class="inline-row">
            <button
              class="btn btn-primary btn-sm"
              type="button"
              disabled={busy}
              onClick={() =>
                void run(() => api.discordConnect(), 'Discord conectado.').then(() => {
                  void api.discordStatus().then((s) => setMessage(s.message));
                })
              }
            >
              {busy ? 'Esperando a Discord…' : 'Conectar Discord'}
            </button>
            <button
              class="btn btn-ghost btn-sm"
              type="button"
              onClick={() => setManual((v) => !v)}
            >
              Usar webhook manual
            </button>
          </div>
          {manual && (
            <div class="inline-row">
              <input
                type="url"
                placeholder="https://discord.com/api/webhooks/…"
                aria-label="URL del webhook de Discord"
                value={webhook}
                style={{ flex: '1 1 220px' }}
                onInput={(e) => setWebhook(e.currentTarget.value)}
              />
              <button
                class="btn btn-secondary btn-sm"
                type="button"
                disabled={busy || !webhook.trim()}
                onClick={() =>
                  void run(() => api.discordSetWebhook(webhook.trim()), 'Webhook guardado.').then(
                    (ok) => {
                      if (ok) {
                        setWebhook('');
                        setManual(false);
                      }
                    }
                  )
                }
              >
                Guardar webhook
              </button>
            </div>
          )}
        </>
      ) : (
        <>
          <div class="modal-list">
            <label class="setting-row">
              <span class="setting-copy">
                <strong>Avisar en {channelLabel}</strong>
              </span>
              <span class="switch">
                <input
                  type="checkbox"
                  checked={status.enabled}
                  onChange={(e) =>
                    void run(() => api.discordSetOptions({ enabled: e.currentTarget.checked }))
                  }
                />
                <span />
              </span>
            </label>

            <label class="setting-row">
              <span class="setting-copy">
                <strong>Mencionar @everyone</strong>
              </span>
              <span class="switch">
                <input
                  type="checkbox"
                  checked={status.mentionEveryone}
                  onChange={(e) =>
                    void run(() =>
                      api.discordSetOptions({ mentionEveryone: e.currentTarget.checked })
                    )
                  }
                />
                <span />
              </span>
            </label>
          </div>

          <label class="field">
            <span class="field-label">
              Mensaje ({'{usuario}'} y {'{url}'})
            </span>
            <input
              type="text"
              maxLength={1500}
              placeholder={status.defaultMessage}
              value={message}
              onInput={(e) => setMessage(e.currentTarget.value)}
              onBlur={saveMessage}
            />
          </label>

          <div class="inline-row">
            <button
              class="btn btn-secondary btn-sm"
              type="button"
              disabled={busy}
              onClick={() => void run(() => api.discordTest(), 'Prueba enviada.')}
            >
              Enviar prueba
            </button>
            <button
              class="btn btn-danger-ghost btn-sm"
              type="button"
              disabled={busy}
              onClick={() => void run(() => api.discordDisconnect(), 'Discord desconectado.')}
            >
              Desconectar Discord
            </button>
          </div>
        </>
      )}

      {note && (
        <p class="field-hint" role="status">
          {note}
        </p>
      )}
    </div>
  );
}
