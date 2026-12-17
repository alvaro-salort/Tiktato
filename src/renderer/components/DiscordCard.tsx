import { useEffect, useState } from 'preact/hooks';
import type { DiscordActionResult } from '../../shared/ipc';
import type { DiscordStatus } from '../../shared/types';

const EMPTY: DiscordStatus = {
  connected: false,
  enabled: true,
  channelName: '',
  message: '',
  mentionEveryone: false,
  defaultMessage: '🔴 ¡{usuario} está en vivo en TikTok! {url}'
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

  return (
    <div class="discord-card">
      <div class="section-label">📣 Avisale a tus seguidores cuando estés por streamear</div>
      {!status.connected ? (
        <>
          <div class="row mt-1">
            <button
              class="btn btn-primary btn-small"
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
          </div>
          <p class="field-hint mt-1">
            <a
              href="#"
              onClick={(e) => {
                e.preventDefault();
                setManual((v) => !v);
              }}
            >
              usar webhook manual
            </a>
          </p>
          {manual && (
            <div class="row mt-1">
              <input
                class="input"
                type="url"
                placeholder="https://discord.com/api/webhooks/…"
                value={webhook}
                onInput={(e) => setWebhook(e.currentTarget.value)}
              />
              <button
                class="btn btn-secondary btn-small"
                type="button"
                disabled={busy || !webhook.trim()}
                onClick={() =>
                  void run(() => api.discordSetWebhook(webhook.trim()), 'Webhook guardado.').then(
                    (ok) => {
                      if (ok) setWebhook('');
                    }
                  )
                }
              >
                Guardar
              </button>
            </div>
          )}
        </>
      ) : (
        <>
          <label class="checkline mt-1">
            <input
              type="checkbox"
              checked={status.enabled}
              onChange={(e) => void run(() => api.discordSetOptions({ enabled: e.currentTarget.checked }))}
            />
            <span>
              Avisando en {status.channelName ? `#${status.channelName.replace(/^#/, '')}` : 'tu canal de Discord'}
            </span>
          </label>
          <label class="field mt-1">
            <span class="field-hint">Mensaje ({'{usuario}'} y {'{url}'})</span>
            <input
              class="input"
              type="text"
              maxLength={1500}
              placeholder={status.defaultMessage}
              value={message}
              onInput={(e) => setMessage(e.currentTarget.value)}
              onBlur={saveMessage}
            />
          </label>
          <label class="checkline mt-1">
            <input
              type="checkbox"
              checked={status.mentionEveryone}
              onChange={(e) =>
                void run(() => api.discordSetOptions({ mentionEveryone: e.currentTarget.checked }))
              }
            />
            <span>Mencionar @everyone</span>
          </label>
          <div class="row mt-1">
            <button
              class="btn btn-secondary btn-small"
              type="button"
              disabled={busy}
              onClick={() => void run(() => api.discordTest(), 'Prueba enviada.')}
            >
              Enviar prueba
            </button>
            <button
              class="btn btn-ghost btn-danger btn-small"
              type="button"
              disabled={busy}
              onClick={() => void run(() => api.discordDisconnect(), 'Discord desconectado.')}
            >
              Desconectar
            </button>
          </div>
        </>
      )}
      {note && (
        <p class="field-hint mt-1" role="status">
          {note}
        </p>
      )}
    </div>
  );
}
