# TikTato

**English** · [Español](README.es.md) · [Português](README.pt.md)

[![Version](https://img.shields.io/github/v/release/alvaro-salort/Tiktato?style=for-the-badge&logo=github&logoColor=white&color=2ea44f&label=VERSION)](https://github.com/alvaro-salort/Tiktato/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/alvaro-salort/Tiktato/total?style=for-the-badge&logo=windows&logoColor=white&color=0078D4&label=DOWNLOADS)](https://github.com/alvaro-salort/Tiktato/releases)
[![License](https://img.shields.io/badge/LICENSE-GPLv3-E95420?style=for-the-badge&logo=gnu&logoColor=white)](LICENSE)

Free, open-source desktop app for Windows. Connect your TikTok LIVE stream to real-time sound alerts, overlays, an interactive 2D Coin Jar, and chat TTS for OBS Studio and TikTok LIVE Studio — no account required, no subscriptions, no paywall.

> Independent project under GPLv3, not affiliated with TikTok. Only use it on streams and accounts you have the right to manage.

[![TikTato Showcase](docs/showcase-poster.jpg)](docs/showcase~2.mp4)

> ▶ [Watch the showcase video (with sound)](docs/showcase~2.mp4)

## Download

- [Windows Installer (NSIS, with automatic updates)](https://github.com/alvaro-salort/Tiktato/releases/latest)
- [Portable version for Windows](https://github.com/alvaro-salort/Tiktato/releases/latest)

Requires Windows 10 or 11 (64-bit).

![TikTato dashboard](docs/en/dashboard.png)

## Features

- **Sound alerts & rules:** assign your own audio files (MP3, WAV, OGG, M4A, AAC, FLAC, or WEBM up to 30 MB) or the 6 built-in sounds to gifts, follows, shares, likes, subscriptions, and joins. Includes a regional TikTok gift catalog and unified combo/streak control.
- **Alert overlay:** transparent local browser source with a unique token for OBS Studio, or a dedicated chroma-key window (green, blue, magenta, dark, or transparent) for TikTok LIVE Studio.
- **Interactive 2D Coin Jar:** gifts fall with real physics (Matter.js) and Suika-style merging inside an SVG jar with a coin goal, pop-up alert bubble, and rotating top-donor leaderboard. Works as a browser source in OBS Studio or as a dedicated chroma window in TikTok LIVE Studio.
- **Chat & gift voice (TTS):** uses Windows local voices by default and supports Fish Audio with your own API key (BYOK), favorites browser, role filters, real alert ducking across OBS, LIVE Studio, and the dashboard, anti-spam filtering, and automatic queue cleanup when a moderator deletes a message.
- **Multilingual (EN / ES / PT-BR):** auto-detects your OS language and lets you switch anytime under **Settings → General → Language**.
- **Privacy & appearance:** TikTok sessions and API keys are encrypted locally with Windows DPAPI (`safeStorage`). Automatic light/dark theme follows the clock (dark from 20:00 to 07:00) or can be pinned manually.

![2D Coin Jar in action](docs/jar-demo.gif)

## Discord Live Alerts

Under **Settings → Integrations → Discord alerts**, click **Connect Discord**, pick a channel, and you are done: whenever you go live, TikTato posts a notification (at most once per live / 30 min — reconnects will not spam). Customize the message with `{usuario}` / `{user}` and `{url}`, toggle `@everyone`, and send a test message. Manual webhook URLs are also supported. No Discord tokens are stored, only the webhook URL.

## Portable Version & Updates

The NSIS installer (`Tiktato-Setup-*.exe`) updates automatically from GitHub Releases without requiring admin rights. The portable build cannot self-update because Windows locks the running executable.

If you run the portable build from a USB drive, create a `tiktato-data` folder next to the `.exe` to store your config and sounds there instead of `%APPDATA%\tiktato`. Sessions and DPAPI-encrypted keys are tied to each PC, so you will need to sign in again on a new machine.

## Development

Requires Node.js 22 or newer (TypeScript + Preact + esbuild):

```bash
git clone https://github.com/alvaro-salort/Tiktato.git
cd Tiktato
npm install
npm run build
npm test
npm start
```

To build the NSIS installer and portable executable in `dist/`:

```bash
npm run dist
```

## Contributing

Bug reports, ideas, translations, and pull requests are welcome. If TikTato helps your streams, consider starring the repository!

## License

[GNU General Public License v3.0](LICENSE).
