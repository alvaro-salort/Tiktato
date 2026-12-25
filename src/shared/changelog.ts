import type { ReleaseNotes } from './types';

export const RELEASE_NOTES_BY_VERSION: Readonly<Record<string, ReleaseNotes>> = {
  '2.2.0': {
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
  }
};

export function getReleaseNotes(version: string): ReleaseNotes | null {
  const clean = String(version || '').trim().replace(/^v/i, '');
  return RELEASE_NOTES_BY_VERSION[clean] || null;
}

export function resolveWhatsNew({
  previousSeenVersion,
  currentVersion,
  isExistingInstall
}: {
  previousSeenVersion?: string;
  currentVersion: string;
  isExistingInstall: boolean;
}): ReleaseNotes | null {
  if (!isExistingInstall) return null;
  const current = String(currentVersion || '').trim().replace(/^v/i, '');
  const previous = String(previousSeenVersion || '').trim().replace(/^v/i, '');
  if (!current || previous === current) return null;
  return getReleaseNotes(current);
}
