import { useEffect, useState } from 'preact/hooks';
import type { AppState, JarConfig } from '../../shared/types';
import { clampNumber, formatNumber } from '../../shared/utils';
import { Icon } from './Icons';

export interface JarViewProps {
  state: AppState;
  onUpdateJar: (patch: Partial<JarConfig>, toastMessage?: string) => Promise<boolean>;
  onOpenJarStudio: () => Promise<void>;
  onCopyJarUrl: () => Promise<void>;
  onOpenJarBrowser: () => Promise<void>;
  onOpenJarSettings: () => void;
  onTestJarGift: (sample: { giftName: string; coins: number; repeatCount: number }) => Promise<void>;
  onResetJar: () => Promise<void>;
}

export function JarView({
  state,
  onUpdateJar,
  onOpenJarStudio,
  onCopyJarUrl,
  onOpenJarBrowser,
  onOpenJarSettings,
  onTestJarGift,
  onResetJar
}: JarViewProps) {
  const jar = state.jar;
  const percent = Math.max(0, Math.min(100, Number(jar?.percent) || 0));
  const roundedPercent = Math.round(percent);
  const completed = Boolean(jar?.completed || percent >= 100);
  const goalCoins = Number(jar?.goalCoins || 1000);
  const [goalDraft, setGoalDraft] = useState(String(goalCoins));

  useEffect(() => {
    setGoalDraft(String(goalCoins));
  }, [goalCoins]);

  const commitGoal = () => {
    const nextGoal = Math.round(clampNumber(goalDraft, goalCoins, 1, 100_000_000));
    setGoalDraft(String(nextGoal));
    if (nextGoal !== goalCoins) {
      void onUpdateJar({ goalCoins: nextGoal }, 'Meta del frasco actualizada');
    }
  };

  return (
    <div id="panel-jar" class="tab-panel" role="tabpanel" aria-labelledby="tab-jar">
      <section class={`card card-jar ${completed ? 'is-complete' : ''}`}>
        <header class="card-head">
          <div class="card-title-group">
            <div class="card-icon-badge">
              <Icon name="coins" />
            </div>
            <div>
              <h2>Frasco de donaciones</h2>
              <p>Física interactiva de monedas y regalos cayendo en tiempo real.</p>
            </div>
          </div>
          <span class={`chip ${completed ? 'is-ok' : ''}`}>
            {completed ? `✓ META (${roundedPercent}%)` : `${roundedPercent}%`}
          </span>
        </header>

        <div class="card-body jar-body-layout">
          <div class="jar-controls-col">
            {/* Resumen numérico y meta editable */}
            <div class="jar-stats-panel">
              <div class="jar-stat-item">
                <span class="jar-stat-label">Monedas acumuladas / Meta</span>
                <strong class="jar-stat-val">
                  {formatNumber(jar?.currentCoins || 0)} / {formatNumber(goalCoins)}
                </strong>
              </div>
              <div class="jar-stat-item">
                <span class="jar-stat-label">Total donaciones</span>
                <span class="jar-stat-sub">
                  {formatNumber(jar?.currentGifts || 0)}{' '}
                  {(jar?.currentGifts || 0) === 1 ? 'regalo' : 'regalos'}
                </span>
              </div>
              <label class="field jar-goal-field">
                <span>Meta de monedas</span>
                <input
                  id="jarGoal"
                  type="number"
                  min={1}
                  step={1}
                  value={goalDraft}
                  onInput={(e) => setGoalDraft(e.currentTarget.value)}
                  onBlur={commitGoal}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitGoal();
                    }
                  }}
                />
              </label>
            </div>

            {/* Pruebas rápidas */}
            <div class="jar-tests-box">
              <span class="field-label">Lanzar regalo de prueba al frasco:</span>
              <div class="quick-tests">
                <button
                  class="btn btn-secondary btn-small"
                  type="button"
                  onClick={() =>
                    void onTestJarGift({ giftName: 'Rosa', coins: 1, repeatCount: 1 })
                  }
                >
                  +1 Rosa
                </button>
                <button
                  class="btn btn-secondary btn-small"
                  type="button"
                  onClick={() =>
                    void onTestJarGift({ giftName: 'Rosa', coins: 1, repeatCount: 10 })
                  }
                >
                  x10 Combo
                </button>
                <button
                  class="btn btn-secondary btn-small"
                  type="button"
                  onClick={() =>
                    void onTestJarGift({ giftName: 'Galaxia', coins: 1000, repeatCount: 1 })
                  }
                >
                  +1000 Galaxia
                </button>
              </div>
            </div>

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
                  onClick={() => void onOpenJarStudio()}
                >
                  <Icon name="window" />
                  Abrir ventana (Chroma)
                </button>
              </div>
              <ol class="setup-steps">
                <li>
                  Pulsa <strong>Abrir ventana (Chroma)</strong> para abrir el frasco en una ventana
                  con fondo verde.
                </li>
                <li>
                  En <strong>TikTok LIVE Studio</strong>, añade <strong>Captura de ventana</strong>,
                  elige la ventana del frasco y activa <strong>Chroma Key</strong>.
                </li>
              </ol>
              <label class="checkline mt-2">
                <input
                  id="jarAutoOpenStudio"
                  type="checkbox"
                  checked={Boolean(jar?.autoOpenStudio)}
                  onChange={(e) => {
                    const checked = e.currentTarget.checked;
                    void onUpdateJar(
                      { autoOpenStudio: checked },
                      checked
                        ? 'El frasco se abrirá automáticamente al iniciar TikTato'
                        : 'Apertura automática del frasco desactivada'
                    );
                  }}
                />
                <span>Abrir automáticamente al iniciar TikTato</span>
              </label>
            </div>

            {/* Opción 2: OBS Studio */}
            <div class="setup-platform-box">
              <div class="setup-platform-head">
                <div>
                  <span class="platform-badge platform-badge-obs">OBS Studio</span>
                  <h3>Fuente de Navegador (800 × 600)</h3>
                </div>
                <button
                  class="btn btn-ghost btn-small"
                  type="button"
                  onClick={() => void onOpenJarBrowser()}
                >
                  <Icon name="external" />
                  Vista previa
                </button>
              </div>
              <div class="url-input-group mt-2">
                <input
                  id="jarUrl"
                  readOnly
                  value={state.jarUrl || ''}
                  aria-label="Enlace del frasco para OBS Studio"
                />
                <button
                  class="btn btn-secondary btn-small"
                  type="button"
                  onClick={() => void onCopyJarUrl()}
                >
                  <Icon name="copy" />
                  Copiar enlace
                </button>
              </div>
              <p class="field-hint">
                En OBS Studio añade una fuente <strong>Navegador</strong>, pega este enlace y usa
                resolución <strong>800 × 600</strong>.
              </p>
            </div>
          </div>

          {/* Visual animado del frasco */}
          <div class="jar-visual-col">
            <div class="jar-visual-stage" style={{ '--jar-accent': jar?.accent || '#e83e5f' }}>
              <div class="jar-mini" aria-hidden="true">
                <div class="jar-mini-lid" />
                <div class="jar-mini-glass">
                  <div class="jar-mini-fill" style={{ height: `${percent}%` }} />
                  <span class="jar-mini-shine" />
                </div>
              </div>
              <div class="jar-visual-caption">
                <strong>{roundedPercent}% completado</strong>
                <span>
                  {formatNumber(jar?.currentCoins || 0)} de {formatNumber(goalCoins)} monedas
                </span>
              </div>
            </div>
          </div>
        </div>

        <footer class="card-foot">
          <button
            class="btn btn-secondary btn-small"
            type="button"
            onClick={onOpenJarSettings}
          >
            <Icon name="settings" />
            Personalizar frasco
          </button>
          <button
            class="btn btn-ghost btn-danger btn-small"
            type="button"
            onClick={() => void onResetJar()}
          >
            <Icon name="trash" />
            Vaciar frasco
          </button>
        </footer>
      </section>
    </div>
  );
}
