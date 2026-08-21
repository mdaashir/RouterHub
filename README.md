# RouterHub

Electron desktop launcher for managing Docker-based **9router** and **OmniRoute** instances.

## Requirements

- Node.js 22 or newer
- Docker Desktop running, or installed so the launcher can start it
- Internet access for pulling images and reading public GitHub releases

## Development

```bash
npm install
npm run check
npm test
npm start
```

`npm run build` compiles the Electron main process into `out/`.

## Packaging

```bash
npm run package
npm run make:win
npm run make:mac
npm run make:linux
```

The renderer is kept in `app/` and is included in packaged builds. The Electron shell is compiled from `shell/`.

## Supported workflows

- Check Docker availability and start Docker Desktop when detected.
- Create, start, stop, restart, clone, rename, inspect logs, open, and delete local router instances.
- Install and remove validated router image tags.
- Save and remove remote router URLs.
- Configure the number of semver-tagged images retained after installation.
- OmniRoute instances share a managed Redis dependency on the legacy-compatible `router-launcher` Docker network.

The launcher allocates non-conflicting host ports for managed containers. Redis is available to OmniRoute through the Docker network and is not published to the host. Existing Docker resources keep the `router-launcher` network and label identifiers for compatibility.

## Persistent state

RouterHub settings and remote instances are stored under the platform application-data directory:

- Windows: `%APPDATA%/routerhub/state.json`
- macOS: `~/Library/Application Support/routerhub/state.json`
- Linux: `~/.routerhub/state.json`

Electron `safeStorage` is used for credentials when available. If the state file is corrupt, the launcher preserves a timestamped `.corrupt-*` copy before starting with empty state.
