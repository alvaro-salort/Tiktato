import type { AppLocale } from './i18n';
import type { ReleaseNotes } from './types';

export const RELEASE_NOTES_BY_VERSION: Readonly<
  Record<string, Readonly<Record<AppLocale, ReleaseNotes>>>
> = {
  '2.2.0': {
    es: {
      version: '2.2.0',
      title: 'Novedades en v2.2.0',
      items: [
        {
          label: 'Rediseño UI',
          text: 'Le pegamos una lavada de cara a TikTato. Misma papa, menos relleno. Espero que les guste.'
        },
        {
          label: 'Frasco realista',
          text: 'Jubilamos el líquido amarillo sospechoso. Ahora ves el frasco real con tus regalos dentro de la app.'
        },
        {
          label: 'Opciones avanzadas',
          text: 'Guardamos lo técnico para que TTS y los paneles respiren (no borramos nada, palabra de papa).'
        }
      ]
    },
    en: {
      version: '2.2.0',
      title: "What's new in v2.2.0",
      items: [
        {
          label: 'UI redesign',
          text: 'Gave TikTato a fresh coat of paint. Same potato, less clutter. Hope you like it.'
        },
        {
          label: 'Realistic Coin Jar',
          text: 'Retired the suspicious yellow liquid. Now you see the real jar with your gifts right inside the app.'
        },
        {
          label: 'Advanced options',
          text: 'Tucked technical controls away so TTS and panels can breathe (nothing deleted, potato promise).'
        }
      ]
    },
    pt: {
      version: '2.2.0',
      title: 'Novidades na v2.2.0',
      items: [
        {
          label: 'Redesign da UI',
          text: 'Demos um tapa no visual do TikTato. A mesma batata, menos poluição. Espero que curtam.'
        },
        {
          label: 'Pote realista',
          text: 'Aposentamos o líquido amarelo suspeito. Agora você vê o pote real com seus presentes dentro do app.'
        },
        {
          label: 'Opções avançadas',
          text: 'Guardamos a parte técnica para o TTS e os painéis respirarem (não apagamos nada, palavra de batata).'
        }
      ]
    }
  },
  '2.3.0': {
    es: {
      version: '2.3.0',
      title: 'Novedades en v2.3.0',
      items: [
        {
          label: 'Inglés y portugués',
          text: 'TikTato detecta el idioma de tu sistema (y podés cambiarlo en Ajustes). Misma papa, ahora políglota.'
        },
        {
          label: 'Overlays y TTS en tu idioma',
          text: 'Alertas, frasco y voz se adaptan solos sin tocar el título de ventana de LIVE Studio.'
        },
        {
          label: 'Más cerca de la comunidad',
          text: 'Sumamos un enlace discreto a GitHub en Ayuda por si querés reportar un bug o dejar una estrella.'
        }
      ]
    },
    en: {
      version: '2.3.0',
      title: "What's new in v2.3.0",
      items: [
        {
          label: 'English & Portuguese',
          text: 'Auto-detected from your OS language and switchable anytime in Settings. Same potato, now multilingual.'
        },
        {
          label: 'Localized overlays & TTS',
          text: 'Alerts, 2D Coin Jar HUD, and gift narration match your language without touching LIVE Studio window titles.'
        },
        {
          label: 'Open-source friendly',
          text: 'Added a subtle GitHub link in Help if you ever want to report a bug or drop a star.'
        }
      ]
    },
    pt: {
      version: '2.3.0',
      title: 'Novidades na v2.3.0',
      items: [
        {
          label: 'Inglês e português',
          text: 'Detecção automática pelo idioma do sistema, com seletor em Configurações. A mesma batata, agora poliglota.'
        },
        {
          label: 'Overlays e TTS no seu idioma',
          text: 'Alertas, pote de doações 2D e narração de presentes em português sem quebrar cenas do LIVE Studio.'
        },
        {
          label: 'Código aberto',
          text: 'Adicionamos um link discreto para o GitHub em Ajuda para bugs, ideias ou aquela estrelinha.'
        }
      ]
    }
  }
};

function compareSemver(a: string, b: string): number {
  const pa = a.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export function getReleaseNotes(version: string, locale: AppLocale = 'es'): ReleaseNotes | null {
  const clean = String(version || '').trim().replace(/^v/i, '');
  const entry = RELEASE_NOTES_BY_VERSION[clean];
  if (!entry) return null;
  return entry[locale] || entry.es;
}

export function resolveWhatsNew({
  previousSeenVersion,
  currentVersion,
  isExistingInstall,
  locale = 'es'
}: {
  previousSeenVersion?: string;
  currentVersion: string;
  isExistingInstall: boolean;
  locale?: AppLocale;
}): ReleaseNotes | null {
  if (!isExistingInstall) return null;
  const current = String(currentVersion || '').trim().replace(/^v/i, '');
  const previous = String(previousSeenVersion || '').trim().replace(/^v/i, '');
  if (!current || previous === current) return null;

  if (current === '2.3.0' && (!previous || compareSemver(previous, '2.2.0') < 0)) {
    const v22 = getReleaseNotes('2.2.0', locale);
    const v23 = getReleaseNotes('2.3.0', locale);
    if (v22 && v23) {
      return {
        version: '2.3.0',
        title: v23.title,
        items: [v22.items[0], v22.items[1], v23.items[0], v23.items[1]]
      };
    }
  }

  return getReleaseNotes(current, locale);
}
