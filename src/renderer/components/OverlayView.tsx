import { useEffect, useState } from 'preact/hooks';
import type { AppState, OverlayPosition, PublicOverlayConfig } from '../../shared/types';
import { clampNumber } from '../../shared/utils';
import type { BroadcastPlatform } from '../lib/helpers';
import { useI18n } from '../lib/i18n-context';
import { Icon } from './Icons';
import { PlatformConnector } from './PlatformConnector';

export interface OverlayViewProps {
  state: AppState;
  platform: BroadcastPlatform;
  onPlatformChange: (platform: BroadcastPlatform) => void;
  onUpdateOverlay: (patch: Partial<PublicOverlayConfig>) => Promise<boolean>;
  onOpenOverlayStudio: () => Promise<void>;
  onCopyOverlayUrl: () => Promise<void>;
  onOpenOverlayBrowser: () => Promise<void>;
  onTestGift: () => Promise<void>;
}

export function OverlayView({
  state,
  platform,
  onPlatformChange,
  onUpdateOverlay,
  onOpenOverlayStudio,
  onCopyOverlayUrl,
  onOpenOverlayBrowser,
  onTestGift
}: OverlayViewProps) {
  const { locale, t } = useI18n();
  const overlay = state.overlay;
  const accent = overlay?.accent || '#e83e5f';
  const position: OverlayPosition = overlay?.position === 'top' ? 'top' : 'bottom';
  const showGiftImage = overlay?.showGiftImage !== false;
  const durationMs = Number(overlay?.durationMs ?? 4500);

  const [durationDraft, setDurationDraft] = useState(String(durationMs));

  useEffect(() => {
    setDurationDraft(String(durationMs));
  }, [durationMs]);

  const commitDuration = () => {
    const safe = Math.round(clampNumber(durationDraft, 4500, 1500, 20000));
    setDurationDraft(String(safe));
    if (safe !== durationMs) {
      void onUpdateOverlay({ durationMs: safe });
    }
  };

  const durationSeconds =
    locale === 'en'
      ? (durationMs / 1000).toFixed(1)
      : (durationMs / 1000).toFixed(1).replace('.', ',');

  const studioSteps = [t('overlay.studioStep1'), t('overlay.studioStep2')];
  const obsSteps = [t('overlay.obsStep1'), t('overlay.obsStep2'), t('overlay.obsStep3')];

  return (
    <div id="panel-overlay" class="tab-panel" role="tabpanel" aria-labelledby="tab-overlay">
      <div class="view-head">
        <h1 class="view-title">{t('overlay.heading')}</h1>
      </div>

      <div class="two-col-split">
        <div class="stack-col">
          <PlatformConnector
            platform={platform}
            onPlatformChange={onPlatformChange}
            url={state.overlayUrl || ''}
            urlInputId="overlayUrl"
            urlAriaLabel={t('overlay.urlAria')}
            onOpenStudio={onOpenOverlayStudio}
            onCopyUrl={onCopyOverlayUrl}
            onOpenBrowser={onOpenOverlayBrowser}
            studioSteps={studioSteps}
            obsSteps={obsSteps}
          />

          <div class="surface-box">
            <div class="surface-pad">
              <div class="group-label first">
                <span>{t('overlay.aspect')}</span>
              </div>
              <div class="aspect-grid">
                <label class="field">
                  <span class="field-label">{t('overlay.accentColor')}</span>
                  <div class="color-row">
                    <input
                      id="overlayAccent"
                      type="color"
                      value={accent}
                      aria-label={t('overlay.accentColor')}
                      onChange={(e) => void onUpdateOverlay({ accent: e.currentTarget.value })}
                    />
                    <span class="color-hex mono">{accent.toUpperCase()}</span>
                  </div>
                </label>

                <div class="field">
                  <span class="field-label">{t('overlay.position')}</span>
                  <div class="segmented full" role="group" aria-label={t('overlay.positionAria')}>
                    <button
                      type="button"
                      class={`seg-btn ${position === 'bottom' ? 'is-active' : ''}`}
                      aria-pressed={position === 'bottom'}
                      onClick={() => void onUpdateOverlay({ position: 'bottom' })}
                    >
                      {t('overlay.positionBottom')}
                    </button>
                    <button
                      type="button"
                      class={`seg-btn ${position === 'top' ? 'is-active' : ''}`}
                      aria-pressed={position === 'top'}
                      onClick={() => void onUpdateOverlay({ position: 'top' })}
                    >
                      {t('overlay.positionTop')}
                    </button>
                  </div>
                </div>

                <label class="field">
                  <span class="field-label">
                    <span>{t('overlay.duration')}</span>
                    <span>{durationSeconds} s</span>
                  </span>
                  <div class="duration-wrap">
                    <input
                      id="overlayDuration"
                      type="number"
                      min={1500}
                      max={20000}
                      step={250}
                      value={durationDraft}
                      onInput={(e) => setDurationDraft(e.currentTarget.value)}
                      onBlur={commitDuration}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          commitDuration();
                        }
                      }}
                    />
                    <span class="duration-unit">ms</span>
                  </div>
                </label>
              </div>
            </div>

            <label class="setting-row" style={{ borderTop: '1px solid var(--line-subtle)' }}>
              <span class="setting-copy">
                <strong>{t('overlay.showGiftImage')}</strong>
              </span>
              <span class="switch">
                <input
                  id="overlayGiftImage"
                  type="checkbox"
                  checked={showGiftImage}
                  onChange={(e) =>
                    void onUpdateOverlay({ showGiftImage: e.currentTarget.checked })
                  }
                />
                <span />
              </span>
            </label>
          </div>
        </div>

        <section class="surface-box" aria-label={t('overlay.previewAria')}>
          <div class="preview-card-head">
            <h2>{t('overlay.previewTitle')}</h2>
            <span>
              {position === 'top' ? t('overlay.positionTop') : t('overlay.positionBottom')} ·{' '}
              {durationSeconds} s
            </span>
          </div>

          <div
            class={`overlay-stage ${position === 'top' ? 'is-top' : ''}`}
            style={{ '--preview-accent': accent }}
          >
            <div class="obs-alert-card">
              <div class="obs-alert-avatar">
                <img src="assets/logo.png" alt="" />
              </div>
              <div class="obs-alert-body">
                <div class="obs-alert-top">
                  <span class="obs-alert-tag">{t('overlay.previewTagGift')}</span>
                  <span class="obs-alert-coins tabular">{t('overlay.previewCoins')}</span>
                </div>
                <strong class="obs-alert-user">{t('overlay.previewUser')}</strong>
                <span class="obs-alert-detail">{t('overlay.previewDetail')}</span>
              </div>
              {showGiftImage && (
                <div class="obs-alert-gift" aria-hidden="true">
                  <Icon name="gift" />
                </div>
              )}
            </div>
          </div>

          <div class="preview-foot">
            <button
              class="btn btn-primary btn-sm"
              type="button"
              onClick={() => void onTestGift()}
            >
              <Icon name="play" className="icon-sm" />
              {t('overlay.sendTestGift')}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
