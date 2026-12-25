import { useState } from 'preact/hooks';
import type { BroadcastPlatform } from '../lib/helpers';
import { useI18n } from '../lib/i18n-context';
import { Icon } from './Icons';

export interface PlatformConnectorProps {
  platform: BroadcastPlatform;
  onPlatformChange: (platform: BroadcastPlatform) => void;
  url: string;
  urlInputId: string;
  urlAriaLabel: string;
  onOpenStudio: () => Promise<void>;
  onCopyUrl: () => Promise<void>;
  onOpenBrowser: () => Promise<void>;
  studioSteps: readonly string[];
  obsSteps: readonly string[];
  autoOpenStudio?: boolean;
  onToggleAutoOpen?: (enabled: boolean) => void;
}

export function PlatformConnector({
  platform,
  onPlatformChange,
  url,
  urlInputId,
  urlAriaLabel,
  onOpenStudio,
  onCopyUrl,
  onOpenBrowser,
  studioSteps,
  obsSteps,
  autoOpenStudio,
  onToggleAutoOpen
}: PlatformConnectorProps) {
  const { t } = useI18n();
  const [helpOpen, setHelpOpen] = useState(false);
  const isStudio = platform === 'studio';

  return (
    <div class="surface-box">
      <div class="connect-card-head">
        <h2>{t('connector.title')}</h2>
        <div class="segmented" role="group" aria-label={t('connector.platformAria')}>
          <button
            type="button"
            class={`seg-btn ${isStudio ? 'is-active' : ''}`}
            aria-pressed={isStudio}
            onClick={() => onPlatformChange('studio')}
          >
            TikTok LIVE Studio
          </button>
          <button
            type="button"
            class={`seg-btn ${!isStudio ? 'is-active' : ''}`}
            aria-pressed={!isStudio}
            onClick={() => onPlatformChange('obs')}
          >
            OBS Studio
          </button>
        </div>
      </div>

      <div class="connect-card-body">
        {isStudio ? (
          <>
            <div class="connect-action-row">
              <div class="connect-meta-left">
                <strong>{t('connector.dedicatedWindow')}</strong>
                <span class="platform-tag">Chroma Key</span>
              </div>
              <button
                type="button"
                class="btn btn-primary btn-sm"
                onClick={() => void onOpenStudio()}
              >
                <Icon name="window" className="icon-sm" />
                {t('connector.openChroma')}
              </button>
            </div>

            {onToggleAutoOpen && (
              <div class="jar-auto-open-row">
                <label class="setting-row">
                  <span class="setting-copy">
                    <strong>{t('connector.autoOpen')}</strong>
                  </span>
                  <span class="switch">
                    <input
                      id="jarAutoOpenStudio"
                      type="checkbox"
                      checked={Boolean(autoOpenStudio)}
                      onChange={(e) => onToggleAutoOpen(e.currentTarget.checked)}
                    />
                    <span />
                  </span>
                </label>
              </div>
            )}
          </>
        ) : (
          <>
            <div class="connect-action-row">
              <div class="connect-meta-left">
                <strong>{t('connector.browserSource')}</strong>
                <span class="platform-tag">800 × 600</span>
              </div>
              <button
                type="button"
                class="icon-btn bordered"
                aria-label={t('connector.previewInBrowserAria')}
                title={t('connector.previewInBrowser')}
                onClick={() => void onOpenBrowser()}
              >
                <Icon name="external" className="icon-sm" />
              </button>
            </div>

            <div class="url-row">
              <input
                id={urlInputId}
                class="mono"
                type="text"
                readOnly
                value={url}
                aria-label={urlAriaLabel}
              />
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                onClick={() => void onCopyUrl()}
              >
                <Icon name="copy" className="icon-sm" />
                {t('connector.copyObsUrl')}
              </button>
            </div>
          </>
        )}

        <button
          type="button"
          class={`guide-toggle ${helpOpen ? 'is-open' : ''}`}
          aria-expanded={helpOpen}
          onClick={() => setHelpOpen((prev) => !prev)}
        >
          <Icon name="chevronRight" className="disclosure-chevron" />
          <span>{t('connector.howToConnect')}</span>
        </button>

        {helpOpen && (
          <ol class="steps-list">
            {(isStudio ? studioSteps : obsSteps).map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
