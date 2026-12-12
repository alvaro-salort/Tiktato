import { useEffect, useState } from 'preact/hooks';
import type { AppState, OverlayPosition, PublicOverlayConfig } from '../../shared/types';
import { clampNumber } from '../../shared/utils';
import { Icon } from './Icons';

export interface OverlayViewProps {
  state: AppState;
  onUpdateOverlay: (patch: Partial<PublicOverlayConfig>) => Promise<boolean>;
  onOpenOverlayStudio: () => Promise<void>;
  onCopyOverlayUrl: () => Promise<void>;
  onOpenOverlayBrowser: () => Promise<void>;
  onTestGift: () => Promise<void>;
}

export function OverlayView({
  state,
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
      <div class="overlay-layout">
        {/* Columna izquierda: TikTok LIVE Studio + OBS Studio + Personalización directa */}
        <section class="card card-overlay-config">
          <header class="card-head">
            <div class="card-title-group">
              <div class="card-icon-badge">
                <Icon name="monitor" />
              </div>
              <div>
                <h2>Overlay de alertas en pantalla</h2>
                <p>Compatible con TikTok LIVE Studio (Chroma) y OBS Studio (Navegador 800 × 600).</p>
              </div>
            </div>
          </header>

          <div class="card-body">
            {/* Opción 1: TikTok LIVE Studio */}
            <div class="setup-platform-box is-studio">
              <div class="setup-platform-head">
                <div>
                  <span class="platform-badge">TikTok LIVE Studio</span>
                  <h3>Ventana dedicada con Chroma Key</h3>
                </div>
                <button
                  class="btn btn-primary btn-small"
                  type="button"
                  onClick={() => void onOpenOverlayStudio()}
                >
                  <Icon name="window" />
                  Abrir ventana (Chroma)
                </button>
              </div>
              <ol class="setup-steps">
                <li>
                  Pulsa <strong>Abrir ventana (Chroma)</strong> para abrir el overlay en una ventana
                  con fondo verde listo para recortar.
                </li>
                <li>
                  En <strong>TikTok LIVE Studio</strong>, añade <strong>Captura de ventana</strong>,
                  elige la ventana del overlay y activa el filtro <strong>Chroma Key</strong>.
                </li>
              </ol>
            </div>

            {/* Opción 2: OBS Studio */}
            <div class="setup-platform-box mt-3">
              <div class="setup-platform-head">
                <div>
                  <span class="platform-badge platform-badge-obs">OBS Studio</span>
                  <h3>Fuente de Navegador (800 × 600)</h3>
                </div>
                <button
                  class="btn btn-ghost btn-small"
                  type="button"
                  onClick={() => void onOpenOverlayBrowser()}
                >
                  <Icon name="external" />
                  Vista previa en navegador
                </button>
              </div>

              <div class="url-input-group mt-2">
                <input
                  id="overlayUrl"
                  readOnly
                  value={state.overlayUrl || ''}
                  aria-label="Enlace del overlay para OBS Studio"
                />
                <button
                  class="btn btn-secondary btn-small"
                  type="button"
                  onClick={() => void onCopyOverlayUrl()}
                >
                  <Icon name="copy" />
                  Copiar enlace
                </button>
              </div>

              <ol class="setup-steps">
                <li>
                  En OBS Studio, pulsa <strong>+</strong> en Fuentes y elige{' '}
                  <strong>Navegador</strong>.
                </li>
                <li>
                  Pega el enlace copiado y configura el tamaño en <strong>800 × 600</strong>.
                </li>
                <li>
                  Marca <em>«Actualizar el navegador cuando la escena se active»</em>.
                </li>
              </ol>
            </div>

            {/* Personalización directa sin diálogo extra */}
            <div class="section-label mt-4">Personalizar aspecto</div>
            <div class="settings-grid">
              <label class="field">
                <span>Color de acento</span>
                <div class="color-picker-row">
                  <input
                    id="overlayAccent"
                    type="color"
                    value={accent}
                    onChange={(e) => void onUpdateOverlay({ accent: e.currentTarget.value })}
                  />
                  <span class="color-hex">{accent.toUpperCase()}</span>
                </div>
              </label>

              <label class="field">
                <span>Posición en pantalla</span>
                <select
                  id="overlayPosition"
                  value={position}
                  onChange={(e) =>
                    void onUpdateOverlay({ position: e.currentTarget.value as OverlayPosition })
                  }
                >
                  <option value="bottom">Abajo</option>
                  <option value="top">Arriba</option>
                </select>
              </label>

              <label class="field">
                <span>Duración (ms)</span>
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
              </label>

              <label class="toggle-row span-2">
                <span class="toggle-copy">
                  <strong>Mostrar imagen del regalo</strong>
                  <small>Muestra la miniatura del regalo de TikTok junto a la alerta.</small>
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

          <footer class="card-foot">
            <button
              class="btn btn-primary btn-small"
              type="button"
              onClick={() => void onTestGift()}
            >
              <Icon name="play" />
              Enviar regalo de prueba
            </button>
          </footer>
        </section>

        {/* Columna derecha: Vista previa reactiva */}
        <section class="card card-overlay-preview">
          <header class="card-head">
            <div class="card-title-group">
              <div>
                <h2>Vista previa en pantalla</h2>
                <p>
                  Posición: <strong>{position === 'top' ? 'Arriba' : 'Abajo'}</strong> · Duración:{' '}
                  <strong>{durationSeconds} s</strong>
                </p>
              </div>
            </div>
          </header>

          <div class="card-body overlay-preview-body">
            <div
              class={`overlay-demo-box is-pos-${position}`}
              style={{ '--preview-accent': accent }}
              aria-label="Vista previa visual de la alerta de regalo"
            >
              <div class="overlay-demo-card">
                <div class="overlay-demo-avatar">
                  <img src="assets/logo.png" alt="" />
                </div>
                <div class="overlay-demo-body">
                  <div class="overlay-demo-top">
                    <span class="overlay-demo-tag">REGALO</span>
                    <span class="overlay-demo-coins">100 monedas</span>
                  </div>
                  <strong class="overlay-demo-user">Viewer de prueba</strong>
                  <span class="overlay-demo-detail">envió Galaxia</span>
                </div>
                {showGiftImage && (
                  <div class="overlay-demo-gift-thumb" aria-hidden="true">
                    <Icon name="gift" />
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
