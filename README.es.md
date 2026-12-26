# TikTato

[English](README.md) · **Español** · [Português](README.pt.md)

[![Versión](https://img.shields.io/github/v/release/alvaro-salort/Tiktato?style=for-the-badge&logo=github&logoColor=white&color=2ea44f&label=VERSION)](https://github.com/alvaro-salort/Tiktato/releases/latest)
[![Descargas](https://img.shields.io/github/downloads/alvaro-salort/Tiktato/total?style=for-the-badge&logo=windows&logoColor=white&color=0078D4&label=DESCARGAS)](https://github.com/alvaro-salort/Tiktato/releases)
[![Licencia](https://img.shields.io/badge/LICENCIA-GPLv3-E95420?style=for-the-badge&logo=gnu&logoColor=white)](LICENSE)

App de escritorio gratuita y de código abierto para Windows. Conecta tu directo de TikTok LIVE con alertas de sonido, overlays y voz en tiempo real para OBS Studio y TikTok LIVE Studio.

> Proyecto independiente bajo GPLv3, sin afiliación con TikTok. Úsalo solo en directos y cuentas que tengas derecho a gestionar.

[![Showcase de TikTato](docs/showcase-poster.jpg)](docs/showcase~2.mp4)

> ▶ [Ver el video showcase (con sonido)](docs/showcase~2.mp4)

## Descargar

- [Instalador de Windows (NSIS, con actualizaciones automáticas)](https://github.com/alvaro-salort/Tiktato/releases/latest)
- [Versión portable para Windows](https://github.com/alvaro-salort/Tiktato/releases/latest)

Requiere Windows 10 u 11 de 64 bits.

![Panel principal de TikTato](docs/dashboard.png)

## Qué hace

- **Alertas y sonidos:** asigna audios propios (MP3, WAV, OGG, M4A, AAC, FLAC o WEBM hasta 30 MB) o los 6 sonidos integrados a regalos, follows, shares, likes, suscripciones y entradas. Incluye catálogo de regalos según tu región y control unificado de rachas por regalo.
- **Overlay de alertas:** fuente de navegador local transparente con token único para OBS Studio o ventana dedicada con fondo chroma (verde, azul, magenta, oscuro o transparente) para TikTok LIVE Studio.
- **Frasco de donaciones 2D:** los regalos caen con física (Matter.js) y fusión progresiva dentro de un frasco SVG con meta, burbuja de alerta y ranking rotativo de donantes. Funciona como fuente de navegador en OBS Studio o como ventana chroma dedicada para TikTok LIVE Studio.
- **Voz del chat y regalos (TTS):** usa las voces locales de Windows por defecto y admite Fish Audio con tu propia API key (BYOK), explorador con voces favoritas (`Favoritas`), filtros por rol, atenuación automática de alertas al hablar (ducking real en OBS, LIVE Studio y el panel), filtro anti-spam y borrado automático en cola si un moderador elimina el mensaje.
- **Multilenguaje (ES / EN / PT-BR):** detecta automáticamente el idioma de tu sistema y permite cambiarlo desde **Ajustes → General → Idioma**.
- **Privacidad y apariencia:** las sesiones de TikTok y claves de API se cifran localmente con DPAPI de Windows (`safeStorage`). El tema cambia solo entre claro y oscuro según la hora (oscuro de 20:00 a 07:00) o se fija manualmente.

![Frasco de donaciones en acción](docs/jar-demo.gif)

## Aviso en Discord al prender el live

En **Ajustes → Integraciones → Avisos en Discord**, pulsa **Conectar Discord**, elige el canal y listo: al conectarte a tu live TikTato publica un aviso (máximo uno cada 30 min, las reconexiones no repiten). Puedes personalizar el mensaje con `{usuario}` y `{url}`, mencionar `@everyone` y enviar una prueba. Como alternativa existe «usar webhook manual». Solo avisa con TikTato abierto; no se guardan tokens de Discord, solo la URL del webhook.

## Versión portable y actualizaciones

La versión instalada con NSIS (`Tiktato-Setup-*.exe`) se actualiza sola desde GitHub Releases sin pedir permisos de administrador. La portable no puede auto-actualizarse porque Windows bloquea el ejecutable mientras corre.

Si usas la portable en un pendrive, crea una carpeta `tiktato-data` junto al `.exe` para guardar allí la configuración y los sonidos en vez de `%APPDATA%\tiktato`. Las sesiones y claves cifradas con DPAPI dependen de cada PC, así que al cambiar de equipo tendrás que volver a iniciar sesión.

## Desarrollo

Requiere Node.js 22 o superior (TypeScript + Preact + esbuild):

```bash
git clone https://github.com/alvaro-salort/Tiktato.git
cd Tiktato
npm install
npm run build
npm test
npm start
```

Para generar el instalador NSIS y el portable en `dist/`:

```bash
npm run dist
```

## Licencia

[GNU General Public License v3.0](LICENSE).
