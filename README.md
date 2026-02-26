# ota-server

> Part of [rebrand-grapheneos](https://github.com/rebrand-grapheneos). See the [main documentation](https://github.com/rebrand-grapheneos/local_manifests) for the complete guide.

OTA (Over-The-Air) update server reference implementation for delivering OS updates to devices. Built with Express.js.

> **Note:** This is a reference implementation. The Updater app (`packages/apps/Updater`) is not modified in this project. When implementing custom OTA delivery, you will need to modify both this server and the Updater app to match your infrastructure. See [Updater App Integration](#updater-app-integration) for details.

## Prerequisites

- Node.js 18+
- npm

## Installation

```bash
npm install
```

## Running

```bash
# Production (port 80)
npm start

# Development (auto-reload on changes)
npm run dev
```

## API Endpoints

| Endpoint | Method | Description |
|---|---|---|
| `/api/health` | GET | Health check, returns `{ status: "ok" }` |
| `/api/devices` | GET | List registered devices from metadata directory |
| `/api/ota/<DEVICE>-<CHANNEL>` | GET | Serve update metadata for the Updater app |
| `/api/ota/<FILENAME>` | GET | Download OTA files (.zip, .sig) |

### GET /api/devices

Returns all devices that have metadata registered:

```json
{
  "devices": [
    { "id": "cheetah", "codename": "cheetah", "name": "Pixel 7 Pro", "supported": true }
  ]
}
```

### GET /api/ota/\<DEVICE\>-\<CHANNEL\>

Returns plain-text metadata for the Updater app:

```
2025110800 1730851200 cheetah stable
```

Format: `<BUILD_NUMBER> <TIMESTAMP> <DEVICE> <CHANNEL>`

### GET /api/ota/\<FILENAME\>

Serves OTA zip and signature files from the `files/` directory. Supports:
- `*.zip` -- OTA update packages (Content-Type: application/zip)
- `*.sig` -- Signature files (Content-Type: application/octet-stream)

Files are served with `Cache-Control: public, max-age=31536000` (1 year).

## Deploy CLI

The `deploy.js` CLI manages device registrations and OTA file deployment.

### Deploy a Release

```bash
npm run deploy -- --device <DEVICE> --version <BUILD_NUMBER> --channel <CHANNEL>
```

This command:
1. Searches for the release directory at `../**/releases/*/release-<DEVICE>-<BUILD_NUMBER>/`
2. Copies OTA files to `files/`
3. Extracts the timestamp from OTA metadata (`META-INF/com/android/metadata`)
4. Creates metadata files in `metadata/` for both the channel and its `-security-preview` variant

### Delete a Channel

```bash
npm run deploy -- delete <DEVICE> <CHANNEL>
```

Removes metadata for the device+channel. If no other channel references the same version, the OTA files are also deleted.

### Promote Between Channels

```bash
npm run deploy -- move <FROM_CHANNEL> <TO_CHANNEL>
```

Moves all devices from one channel to another. Creates new metadata and deletes the old channel entries.

### Examples

```bash
# Deploy cheetah (Pixel 7 Pro) to alpha channel
npm run deploy -- --device cheetah --version 2025110800 --channel alpha

# Deploy tokay (Pixel 9) to testing channel
npm run deploy -- --device tokay --version 2025110800 --channel testing

# Promote all devices from alpha to beta
npm run deploy -- move alpha beta

# Promote all devices from beta to stable
npm run deploy -- move beta stable

# Remove cheetah from testing
npm run deploy -- delete cheetah testing
```

## Directory Structure

```
ota-server/
├── server.js          # Express.js HTTP server
├── deploy.js          # Deployment CLI tool
├── package.json       # Node.js project config
├── .gitignore         # Ignores node_modules/, files/, metadata/
├── files/             # OTA zip and sig files (created by deploy)
│   ├── <DEVICE>-ota_update-<BUILD_NUMBER>.zip
│   ├── <DEVICE>-install-<BUILD_NUMBER>.zip
│   └── <DEVICE>-install-<BUILD_NUMBER>.zip.sig
└── metadata/          # Channel metadata files (created by deploy)
    ├── <DEVICE>-<CHANNEL>
    └── <DEVICE>-<CHANNEL>-security-preview
```

## Channels

| Channel | Purpose |
|---|---|
| `testing` | Internal testing builds |
| `alpha` | Early access for testers |
| `beta` | Pre-release validation |
| `stable` | Production release |

Each channel automatically has a `-security-preview` variant (e.g., `stable-security-preview`).

**Promotion flow:** `testing` -> `alpha` -> `beta` -> `stable`

## Updater App Integration

> **Not implemented in this project.** The following describes the changes required when you implement custom OTA delivery.

The device's Updater app must be configured to point to this server. This requires adding `packages/apps/Updater` as a new git2 project and modifying:

### OTA URL Configuration

Edit `packages/apps/Updater/res/values/config.xml`:

```xml
<string name="url">https://your-server.example.com/api/ota/</string>
<string name="channel_default">stable</string>
```

### Certificate Pinning

Edit `packages/apps/Updater/res/xml/network_security_config.xml`:

```xml
<network-security-config>
    <base-config cleartextTrafficPermitted="false"/>
    <domain-config>
        <domain includeSubdomains="false">your-server.example.com</domain>
        <pin-set expiration="2026-01-01">
            <pin digest="SHA-256">YOUR_CERTIFICATE_PIN_HERE</pin>
        </pin-set>
    </domain-config>
</network-security-config>
```

Generate your certificate pin:

```bash
openssl s_client -connect your-server.example.com:443 2>/dev/null | \
  openssl x509 -pubkey -noout | \
  openssl pkey -pubin -outform der | \
  openssl dgst -sha256 -binary | \
  base64
```

## Supported Devices

| Codename | Device | Codename | Device |
|---|---|---|---|
| `tokay` | Pixel 9 | `shiba` | Pixel 8 |
| `caiman` | Pixel 9 Pro | `husky` | Pixel 8 Pro |
| `komodo` | Pixel 9 Pro XL | `akita` | Pixel 8a |
| `comet` | Pixel 9 Pro Fold | `panther` | Pixel 7 |
| `tegu` | Pixel 9a | `cheetah` | Pixel 7 Pro |
| `felix` | Pixel Fold | `lynx` | Pixel 7a |
| `tangorpro` | Pixel Tablet | `oriole` | Pixel 6 |
| `frankel` | Pixel 10 | `raven` | Pixel 6 Pro |
| `blazer` | Pixel 10 Pro | `bluejay` | Pixel 6a |
| `mustang` | Pixel 10 Pro XL | | |
| `rango` | Pixel 10 Pro Fold | | |
