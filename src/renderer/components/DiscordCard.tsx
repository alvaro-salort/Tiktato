import { useEffect, useState } from 'preact/hooks';
import type { DiscordActionResult } from '../../shared/ipc';
import type { DiscordStatus } from '../../shared/types';
import { useI18n } from '../lib/i18n-context';

export function DiscordCard() {
  const { t } = useI18n();
  const api = window.tiktato;
  const [status, setStatus] = useState<DiscordStatus>(() => ({
    connected: false,
    enabled: true,
    channelName: '',
    message: '',
    mentionEveryone: false,
    defaultMessage: t('discord.defaultMessage')
  }));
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
    return api.onDiscordStatus((s) => {
      setStatus(s);
      setMessage(s.message);
    });
  }, []);

  const run = async (action: () => Promise<DiscordActionResult>, okNote = ''): Promise<boolean> => {
    setBusy(true);
    setNote('');
    try {
      const result = await action();
      setStatus(result.status);
      setNote(result.ok ? okNote : result.error || t('discord.toast.error'));
      return result.ok;
    } catch {
      setNote(t('discord.toast.retryError'));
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
    : t('discord.channelFallback');

  return (
    <div class="modal-section">
      <div class="modal-section-row">
        <span class="modal-section-title">{t('discord.title')}</span>
        <span class={`status-tag ${status.connected ? 'is-ok' : ''}`}>
          {status.connected ? t('discord.connected') : t('discord.disconnected')}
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
                void run(() => api.discordConnect(), t('discord.toast.connected')).then(() => {
                  void api.discordStatus().then((s) => setMessage(s.message));
                })
              }
            >
              {busy ? t('discord.waiting') : t('discord.connect')}
            </button>
            <button
              class="btn btn-ghost btn-sm"
              type="button"
              onClick={() => setManual((v) => !v)}
            >
              {t('discord.manualWebhook')}
            </button>
          </div>
          {manual && (
            <div class="inline-row">
              <input
                type="url"
                placeholder="https://discord.com/api/webhooks/…"
                aria-label={t('discord.webhookAria')}
                value={webhook}
                style={{ flex: '1 1 220px' }}
                onInput={(e) => setWebhook(e.currentTarget.value)}
              />
              <button
                class="btn btn-secondary btn-sm"
                type="button"
                disabled={busy || !webhook.trim()}
                onClick={() =>
                  void run(
                    () => api.discordSetWebhook(webhook.trim()),
                    t('discord.toast.webhookSaved')
                  ).then((ok) => {
                    if (ok) {
                      setWebhook('');
                      setManual(false);
                    }
                  })
                }
              >
                {t('discord.saveWebhook')}
              </button>
            </div>
          )}
        </>
      ) : (
        <>
          <div class="modal-list">
            <label class="setting-row">
              <span class="setting-copy">
                <strong>{t('discord.notifyIn', { channel: channelLabel })}</strong>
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
                <strong>{t('discord.mentionEveryone')}</strong>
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
              {t('discord.messageLabel', { userToken: '{usuario}', urlToken: '{url}' })}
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
              onClick={() => void run(() => api.discordTest(), t('discord.toast.testSent'))}
            >
              {t('discord.sendTest')}
            </button>
            <button
              class="btn btn-danger-ghost btn-sm"
              type="button"
              disabled={busy}
              onClick={() =>
                void run(() => api.discordDisconnect(), t('discord.toast.disconnected'))
              }
            >
              {t('discord.disconnect')}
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
