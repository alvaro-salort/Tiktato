# TikTato

[English](README.md) · [Español](README.es.md) · **Português**

[![Versão](https://img.shields.io/github/v/release/alvaro-salort/Tiktato?style=for-the-badge&logo=github&logoColor=white&color=2ea44f&label=VERS%C3%83O)](https://github.com/alvaro-salort/Tiktato/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/alvaro-salort/Tiktato/total?style=for-the-badge&logo=windows&logoColor=white&color=0078D4&label=DOWNLOADS)](https://github.com/alvaro-salort/Tiktato/releases)
[![Licença](https://img.shields.io/badge/LICEN%C3%87A-GPLv3-E95420?style=for-the-badge&logo=gnu&logoColor=white)](LICENSE)

App de desktop gratuito e de código aberto para Windows. Conecte sua live do TikTok LIVE com alertas de som, overlays, pote de doações 2D interativo e voz no chat (TTS) em tempo real para OBS Studio e TikTok LIVE Studio — sem conta, sem assinaturas e sem paywall.

> Projeto independente sob GPLv3, sem afiliação com o TikTok. Use apenas em lives e contas que você tenha direito de gerenciar.

[![Showcase do TikTato](docs/showcase-poster.jpg)](docs/showcase~2.mp4)

> ▶ [Assistir ao vídeo showcase (com som)](docs/showcase~2.mp4)

## Baixar

- [Instalador para Windows (NSIS, com atualizações automáticas)](https://github.com/alvaro-salort/Tiktato/releases/latest)
- [Versão portátil para Windows](https://github.com/alvaro-salort/Tiktato/releases/latest)

Requer Windows 10 ou 11 (64 bits).

![Painel principal do TikTato](docs/en/dashboard.png)

## O que ele faz

- **Alertas e sons:** atribua áudios próprios (MP3, WAV, OGG, M4A, AAC, FLAC ou WEBM até 30 MB) ou os 6 sons incluídos a presentes, follows, shares, curtidas, inscrições e entradas. Inclui catálogo regional de presentes e controle unificado de combos.
- **Overlay de alertas:** fonte de navegador local transparente com token único para OBS Studio ou janela dedicada com fundo chroma (verde, azul, magenta, escuro ou transparente) para TikTok LIVE Studio.
- **Pote de doações 2D:** os presentes caem com física real (Matter.js) e fusão progressiva dentro de um pote SVG com meta, balão de alerta e ranking rotativo de doadores. Funciona como fonte de navegador no OBS Studio ou janela chroma no TikTok LIVE Studio.
- **Voz do chat e presentes (TTS):** usa as vozes locais do Windows por padrão e aceita Fish Audio com sua própria API key (BYOK), explorador com favoritas, filtros por cargo, redução automática dos alertas ao falar (ducking real no OBS, LIVE Studio e painel), filtro anti-spam e remoção automática da fila se um moderador apagar a mensagem.
- **Multilíngue (PT-BR / EN / ES):** detecta automaticamente o idioma do sistema e permite trocar a qualquer momento em **Configurações → Geral → Idioma**.
- **Privacidade e aparência:** sessões do TikTok e chaves de API são criptografadas localmente com Windows DPAPI (`safeStorage`). O tema alterna automaticamente entre claro e escuro conforme o horário (escuro das 20:00 às 07:00) ou pode ser fixado manualmente.

![Pote de doações em ação](docs/jar-demo.gif)

## Aviso no Discord ao iniciar a live

Em **Configurações → Integrações → Avisos no Discord**, clique em **Conectar Discord**, escolha o canal e pronto: ao conectar à sua live, o TikTato envia um aviso (no máximo um por live / 30 min — reconexões não repetem). Personalize a mensagem com `{usuario}` / `{user}` e `{url}`, mencione `@everyone` e envie um teste. Também há opção de webhook manual. Nenhum token do Discord é salvo, apenas a URL do webhook.

## Versão portátil e atualizações

A versão instalada com NSIS (`Tiktato-Setup-*.exe`) se atualiza sozinha pelo GitHub Releases sem pedir permissões de administrador. A portátil não pode se auto-atualizar porque o Windows bloqueia o executável em uso.

Se usar a portátil em um pendrive, crie uma pasta `tiktato-data` ao lado do `.exe` para salvar configurações e sons lá em vez de `%APPDATA%\tiktato`. Sessões e chaves criptografadas com DPAPI ficam vinculadas a cada PC, então ao trocar de máquina será necessário entrar novamente.

## Desenvolvimento

Requer Node.js 22 ou superior (TypeScript + Preact + esbuild):

```bash
git clone https://github.com/alvaro-salort/Tiktato.git
cd Tiktato
npm install
npm run build
npm test
npm start
```

Para gerar o instalador NSIS e o portátil em `dist/`:

```bash
npm run dist
```

## Licença

[GNU General Public License v3.0](LICENSE).
