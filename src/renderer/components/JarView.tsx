import { useEffect, useState } from 'preact/hooks';
import type { AppState, JarConfig } from '../../shared/types';
import { clampNumber, formatNumber } from '../../shared/utils';
import { safeRendererImageUrl, type BroadcastPlatform } from '../lib/helpers';
import { Icon } from './Icons';
import { PlatformConnector } from './PlatformConnector';

export interface JarViewProps {
  state: AppState;
  platform: BroadcastPlatform;
  onPlatformChange: (platform: BroadcastPlatform) => void;
  onUpdateJar: (patch: Partial<JarConfig>, toastMessage?: string) => Promise<boolean>;
  onOpenJarStudio: () => Promise<void>;
  onCopyJarUrl: () => Promise<void>;
  onOpenJarBrowser: () => Promise<void>;
  onOpenJarSettings: () => void;
  onTestJarGift: (sample: { giftName: string; coins: number; repeatCount: number }) => Promise<void>;
  onResetJar: () => Promise<void>;
}

const STUDIO_STEPS = [
  'Abre el frasco en su ventana con fondo verde.',
  'En TikTok LIVE Studio, añade Captura de ventana y activa Chroma Key.'
] as const;

const OBS_STEPS = [
  'En OBS Studio, añade una fuente Navegador y pega el enlace.',
  'Configura la resolución en 800 × 600.'
] as const;

const JAR_SLOTS: readonly { x: number; bottom: number; rot: number }[] = [
  { x: 34, bottom: 19, rot: -10 },
  { x: 64, bottom: 19, rot: 12 },
  { x: 49, bottom: 17, rot: -6 },
  { x: 20, bottom: 17, rot: 14 },
  { x: 78, bottom: 17, rot: -12 },
  { x: 25, bottom: 30, rot: -16 },
  { x: 43, bottom: 31, rot: 8 },
  { x: 60, bottom: 31, rot: -8 },
  { x: 76, bottom: 30, rot: 15 },
  { x: 35, bottom: 42, rot: 12 },
  { x: 52, bottom: 43, rot: -14 },
  { x: 70, bottom: 41, rot: 9 },
  { x: 22, bottom: 42, rot: -10 },
  { x: 43, bottom: 52, rot: -6 },
  { x: 62, bottom: 52, rot: 14 },
  { x: 30, bottom: 55, rot: 11 },
  { x: 72, bottom: 55, rot: -13 },
  { x: 50, bottom: 62, rot: 7 }
];

function sizeForCoins(coins: number): number {
  if (coins >= 1000) return 48;
  if (coins >= 100) return 42;
  if (coins >= 5) return 36;
  return 30;
}

export function JarView({
  state,
  platform,
  onPlatformChange,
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
  const currentCoins = Number(jar?.currentCoins || 0);
  const currentGifts = Number(jar?.currentGifts || 0);
  const accent = jar?.accent || '#e83e5f';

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

  const jarItems = (jar?.recentGifts || []).slice(0, JAR_SLOTS.length);
  const topDonor = jar?.topDonors?.[0] || null;
  const topDonorName = topDonor ? topDonor.displayName || topDonor.username || 'Donante' : '';
  const topDonorAvatar = safeRendererImageUrl(topDonor?.avatarUrl);

  return (
    <div id="panel-jar" class="tab-panel" role="tabpanel" aria-labelledby="tab-jar">
      <div class="view-head">
        <h1 class="view-title">Frasco de donaciones</h1>
        <div class="view-actions">
          <button
            class="btn btn-ghost btn-sm"
            type="button"
            onClick={onOpenJarSettings}
          >
            <Icon name="settings" className="icon-sm" />
            Personalizar frasco
          </button>
          <button
            class="btn btn-danger-ghost btn-sm"
            type="button"
            onClick={() => void onResetJar()}
          >
            <Icon name="trash" className="icon-sm" />
            Vaciar frasco
          </button>
        </div>
      </div>

      <div class="jar-grid">
        <div class="stack-col">
          <div class="surface-box surface-pad">
            <div class="jar-progress-top">
              <div class="jar-progress-figure">
                <strong>{formatNumber(currentCoins)}</strong>
                <span>/ {formatNumber(goalCoins)} monedas</span>
              </div>
              <div class="jar-progress-meta tabular">
                <span>
                  {formatNumber(currentGifts)} {currentGifts === 1 ? 'regalo' : 'regalos'}
                </span>
                <span class={`status-tag ${completed ? 'is-ok' : ''}`}>
                  {completed ? 'Meta alcanzada' : `${roundedPercent}%`}
                </span>
              </div>
            </div>

            <div class="progress-track" aria-hidden="true">
              <div
                class={`progress-fill ${completed ? 'is-complete' : ''}`}
                style={{ width: `${percent}%` }}
              />
            </div>

            <label class="field jar-goal-input">
              <span class="field-label">Meta de monedas</span>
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

          <PlatformConnector
            platform={platform}
            onPlatformChange={onPlatformChange}
            url={state.jarUrl || ''}
            urlInputId="jarUrl"
            urlAriaLabel="Enlace del frasco para OBS Studio"
            onOpenStudio={onOpenJarStudio}
            onCopyUrl={onCopyJarUrl}
            onOpenBrowser={onOpenJarBrowser}
            studioSteps={STUDIO_STEPS}
            obsSteps={OBS_STEPS}
            autoOpenStudio={Boolean(jar?.autoOpenStudio)}
            onToggleAutoOpen={(checked) =>
              void onUpdateJar(
                { autoOpenStudio: checked },
                checked
                  ? 'El frasco se abrirá automáticamente al iniciar TikTato'
                  : 'Apertura automática del frasco desactivada'
              )
            }
          />
        </div>

        <section class="surface-box" aria-label="Vista previa del frasco">
          <div class="preview-card-head">
            <h2>Vista previa</h2>
            <span>OBS · LIVE Studio</span>
          </div>

          <div class="jar-real-stage" style={{ '--jar-accent': accent }}>
            <div class="jar-real-scene">
              <div class="jar-hud-coins">
                <div class="jar-hud-coins-row">
                  <img class="jar-hud-coin-icon" src="assets/jar/coin-icon.svg" alt="" />
                  <span class="jar-hud-coins-val">{formatNumber(currentCoins)}</span>
                  <span class="jar-hud-coins-sep">/</span>
                  <span class="jar-hud-coins-goal">{formatNumber(goalCoins)}</span>
                </div>
                <div class="jar-hud-progress-track" aria-hidden="true">
                  <div
                    class={`jar-hud-progress-bar ${completed ? 'is-done' : ''}`}
                    style={{ transform: `scaleX(${percent / 100})` }}
                  />
                </div>
              </div>

              <div class="jar-sandwich" aria-hidden="true">
                <img class="jar-svg-layer is-back" src="assets/jar/jar-back.svg" alt="" />
                <div class="jar-gifts-layer">
                  {jarItems.map((gift, idx) => {
                    const slot = JAR_SLOTS[idx];
                    const imgUrl = safeRendererImageUrl(gift.imageUrl);
                    const sz = sizeForCoins(Number(gift.coins || 1));
                    return (
                      <span
                        key={`${gift.name}:${gift.at}:${idx}`}
                        class="jar-gift-item"
                        style={{
                          left: `${slot.x}%`,
                          bottom: `${slot.bottom}%`,
                          '--sz': `${sz}px`,
                          '--rot': `${slot.rot}deg`
                        }}
                      >
                        {imgUrl ? (
                          <img src={imgUrl} alt="" loading="lazy" />
                        ) : (
                          <Icon name="gift" />
                        )}
                      </span>
                    );
                  })}
                </div>
                <img class="jar-svg-layer is-front" src="assets/jar/jar-front.svg" alt="" />
              </div>

              <div class="jar-hud-leader">
                <img class="jar-hud-medal" src="assets/jar/first.svg" alt="" />
                <span class="jar-hud-avatar">
                  {topDonorAvatar ? (
                    <img src={topDonorAvatar} alt="" />
                  ) : topDonor ? (
                    topDonorName.charAt(0).toUpperCase()
                  ) : (
                    'T'
                  )}
                </span>
                <div class="jar-hud-leader-copy">
                  <strong>{topDonor ? topDonorName : 'Esperando donaciones...'}</strong>
                  <span class="jar-hud-leader-coins">
                    <img src="assets/jar/coin-icon.svg" alt="" />
                    {topDonor ? formatNumber(topDonor.totalCoins) : '0'}
                  </span>
                </div>
                <div class="jar-hud-leader-bar" aria-hidden="true">
                  <span />
                </div>
              </div>
            </div>
          </div>

          <div class="preview-foot is-center">
            <button
              class="btn btn-secondary btn-sm"
              type="button"
              onClick={() =>
                void onTestJarGift({ giftName: 'Rosa', coins: 1, repeatCount: 1 })
              }
            >
              +1 Rosa
            </button>
            <button
              class="btn btn-secondary btn-sm"
              type="button"
              onClick={() =>
                void onTestJarGift({ giftName: 'Rosa', coins: 1, repeatCount: 10 })
              }
            >
              +10 Combo
            </button>
            <button
              class="btn btn-secondary btn-sm"
              type="button"
              onClick={() =>
                void onTestJarGift({ giftName: 'Galaxia', coins: 1000, repeatCount: 1 })
              }
            >
              +1.000 Galaxia
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
