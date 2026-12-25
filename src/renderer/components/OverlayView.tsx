import { useEffect, useState } from 'preact/hooks';
import type { AppState, OverlayPosition, PublicOverlayConfig } from '../../shared/types';
import { clampNumber } from '../../shared/utils';
import type { BroadcastPlatform } from '../lib/helpers';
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

const STUDIO_STEPS = [
  'Abre la ventana dedicada con fondo verde para recortar.',
  'En TikTok LIVE Studio, añade Captura de ventana y activa Chroma Key.'
] as const;

const OBS_STEPS = [
  'En OBS Studio, añade una fuente Navegador y pega el enlace copiado.',
  'Configura el tamaño en 800 × 600.',
  'Activa «Actualizar el navegador cuando la escena se active».'
] as const;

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

  const durationSeconds = (durationMs / 1000).toFixed(1).replace('.', ',');

  return (
    <div id="panel-overlay" class="tab-panel" role="tabpanel" aria-labelledby="tab-overlay">
      <div class="view-head">
        <h1 class="view-title">Overlay de alertas</h1>
      </div>

      <div class="two-col-split">
        <div class="stack-col">
          <PlatformConnector
            platform={platform}
            onPlatformChange={onPlatformChange}
            url={state.overlayUrl || ''}
            urlInputId="overlayUrl"
            urlAriaLabel="Enlace del overlay para OBS Studio"
            onOpenStudio={onOpenOverlayStudio}
            onCopyUrl={onCopyOverlayUrl}
            onOpenBrowser={onOpenOverlayBrowser}
            studioSteps={STUDIO_STEPS}
            obsSteps={OBS_STEPS}
          />

          <div class="surface-box">
            <div class="surface-pad">
              <div class="group-label first">
                <span>Aspecto</span>
              </div>
              <div class="aspect-grid">
                <label class="field">
                  <span class="field-label">Color de acento</span>
                  <div class="color-row">
                    <input
                      id="overlayAccent"
                      type="color"
                      value={accent}
                      aria-label="Color de acento"
                      onChange={(e) => void onUpdateOverlay({ accent: e.currentTarget.value })}
                    />
                    <span class="color-hex mono">{accent.toUpperCase()}</span>
                  </div>
                </label>

                <div class="field">
                  <span class="field-label">Posición</span>
                  <div class="segmented full" role="group" aria-label="Posición del overlay">
                    <button
                      type="button"
                      class={`seg-btn ${position === 'bottom' ? 'is-active' : ''}`}
                      aria-pressed={position === 'bottom'}
                      onClick={() => void onUpdateOverlay({ position: 'bottom' })}
                    >
                      Abajo
                    </button>
                    <button
                      type="button"
                      class={`seg-btn ${position === 'top' ? 'is-active' : ''}`}
                      aria-pressed={position === 'top'}
                      onClick={() => void onUpdateOverlay({ position: 'top' })}
                    >
                      Arriba
                    </button>
                  </div>
                </div>

                <label class="field">
                  <span class="field-label">
                    <span>Duración</span>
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
                <strong>Mostrar imagen del regalo</strong>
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

        <section class="surface-box" aria-label="Vista previa del overlay">
          <div class="preview-card-head">
            <h2>Vista previa</h2>
            <span>
              {position === 'top' ? 'Arriba' : 'Abajo'} · {durationSeconds} s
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
                  <span class="obs-alert-tag">REGALO</span>
                  <span class="obs-alert-coins tabular">100 monedas</span>
                </div>
                <strong class="obs-alert-user">Viewer de prueba</strong>
                <span class="obs-alert-detail">envió Galaxia</span>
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
              Enviar regalo de prueba
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
