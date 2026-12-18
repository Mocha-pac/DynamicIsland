# Dynamic Island for Windows

A Dynamic Island for the Windows desktop: a small pill at the top of the screen that shows what's going on and opens into a panel with music, an AI assistant, focus tools and quick settings.

Built with Electron. It runs in a transparent, always-on-top window that lets clicks pass through.

## Features

- **Closed pill**: clock, what's playing (mini cover and time left), a live lyrics line, Claude Code status and the Robo assistant.
- **Home**: big album cover with previous / play / next / like controls while music plays.
- **Music**: a player plus an optional Spotify panel. Search the whole catalogue, browse your liked songs and playlists, and like or unlike tracks.
- **Robo**: an AI chat that uses the Claude API or a local model through [Ollama](https://ollama.com). It also has a wake word.
- **Claude**: shows what [Claude Code](https://claude.com/claude-code) is doing and lets you answer its prompts from the island.
- **Focus, Tasks, Calendar, Shelf, Clipboard, Alerts, Mirror**: small productivity tabs.
- **Quick settings**: Wi-Fi and Bluetooth tiles, volume and brightness.
- **Auto-hide** when an app is in front, and several themes.

## Requirements

- Windows 10 or 11
- [Node.js](https://nodejs.org) 18 or newer
- PowerShell. It ships with Windows and is used for media, volume, brightness and Wi-Fi.
- Optional: Python 3 for Windows notifications, Ollama for a local AI model.

## Getting started

```bash
git clone https://github.com/Mocha-pac/DynamicIsland.git
cd DynamicIsland
npm install
npm start
```

### Shortcuts

| Keys | Action |
| --- | --- |
| `Ctrl+Alt+I` | Open or close the island |
| `Ctrl+Alt+Space` | Summon Robo |

## Setup

Open **Settings** inside the island.

- **AI**: paste a Claude API key, or set `ANTHROPIC_API_KEY` in your environment. You can pick an Ollama model instead.
- **Spotify (optional)**: create an app at the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard). Add the redirect URI `http://127.0.0.1:47831/callback`, then paste your app's Client ID into the Music tab and connect. The playback controls need Spotify Premium.
- **Claude Code**: the island can add its own hooks to your Claude Code user settings. They talk to it on `127.0.0.1:47830` using a local token, and your other hooks are left alone.

Keys, tokens and settings are stored in `%APPDATA%\dynamic-island`, never in this folder.

## Project layout

| File | What it does |
| --- | --- |
| `main.js` | Window, hover and focus, tray, settings, auto-hide, IPC |
| `app.js`, `index.html`, `style.css` | The island UI and every tab |
| `preload.js` | Bridge between the UI and the main process |
| `media.ps1` | Now-playing info, volume, brightness, Wi-Fi and Bluetooth radios |
| `net.ps1` | Wi-Fi scan and connect |
| `speech.ps1` | Robo wake word |
| `notifications.py` | Windows notification listener |
| `spotify.js` | Spotify Web API (PKCE sign-in) |
| `claude-bridge.js`, `island-reply.cjs` | Claude Code hooks bridge |

## License

ISC
