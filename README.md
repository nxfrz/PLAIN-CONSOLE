# PLAIN OS

\<p align="center">   \<strong>A minimal gaming console experience.\</strong>   \<br />   A black & white gaming interface designed for simplicity. \</p>

\<p align="center">   \<img src="brand/logo-mark.png" alt="Plain OS Logo" width="120" /> \</p>

\<p align="center">   \<a href="[https://github.com/nxfrz/PLAIN-CONSOLE/releases](https://github.com/nxfrz/PLAIN-CONSOLE/releases)">Downloads\</a>   ·   \<a href="docs/GUIDE.md">Documentation\</a>   ·   \<a href="[https://github.com/nxfrz/PLAIN-CONSOLE/issues](https://github.com/nxfrz/PLAIN-CONSOLE/issues)">Issues\</a> \</p>

---

## Overview

**Plain OS** is an experimental gaming console environment built around a clean, monochrome interface.

The goal is simple: transform a computer into a minimal gaming console, with a straightforward interface for browsing and launching games.

Plain OS is available in two forms:

- **Windows:** A standalone x64 application (`.exe`).
- **Linux:** A bootable Debian Live ISO designed to run from a USB drive.

## Features

- Minimalist black & white interface.
- Fullscreen console-style experience.
- Game catalogue management.
- Keyboard navigation.
- Experimental controller support.
- Windows executable launching.
- Linux application catalogue prototype.
- Plain OS update checking and downloading.
- NinoGames version information integration.

## Platforms

| Platform | Format           | Status       |
| -------- | ---------------- | ------------ |
| Windows  | `.exe` installer | Experimental |
| Windows  | Portable `.exe`  | Experimental |
| Linux    | Debian Live ISO  | Prototype    |

> Plain OS is still under development. Some features have not yet been validated on physical hardware.

## Installation

### Windows

1. Open the [Releases](https://github.com/nxfrz/PLAIN-CONSOLE/releases) page.
2. Download the latest Windows build.
3. Run the installer or portable executable.
4. Launch Plain OS.

**Note:** Windows executables are currently unsigned. Windows SmartScreen may display a security warning.

### Linux

Plain OS also provides scripts to build a bootable Debian Live ISO.

For detailed instructions, see the [Linux installation guide](docs/GUIDE.md).

## Development

### Requirements

- Node.js
- npm
- Git

### Clone the repository

```bash
git clone https://github.com/nxfrz/PLAIN-CONSOLE.git
cd PLAIN-CONSOLE
```

### Install dependencies

```bash
cd plain-os
npm ci
```

### Start development

```bash
npm start
```

### Run tests

```bash
npm test
```

### Build for Windows

```bash
npm run dist:win
```

The Windows build command must be executed in a Windows environment.

## Project Structure

```text
PLAIN-CONSOLE/
├── .github/
│   └── workflows/
├── brand/
│   ├── logo-source.png
│   └── logo-mark.png
├── build/
├── catalog/
├── docs/
│   ├── WINDOWS.md
│   ├── GUIDE.md
│   ├── COMPATIBILITE.md
│   └── CATALOGUE.md
├── integrations/
│   └── ninogames/
├── plain-os/
└── scripts/
```

## Compatibility & Limitations

Plain OS is an experimental project. Current limitations include:

- USB persistence is not supported.
- Windows games cannot run directly from the Debian ISO.
- Wine and Proton are not included.
- Controller support remains experimental.
- The catalogue and application launching still require real-device validation.
- Updates can be checked and downloaded, but are not automatically installed.

The Windows version and Linux ISO are separate implementations with different capabilities.

## NinoGames Integration

Plain OS includes a read-only integration for NinoGames.

It can retrieve and display version information and release notes from `version.json`.

It does not currently integrate NinoGames games or its download/update system.

More information: [NinoGames Integration](integrations/ninogames/README.md).

## Documentation

| Document                                      | Description                        |
| --------------------------------------------- | ---------------------------------- |
| [Windows Guide](docs/WINDOWS.md)              | Windows builds and troubleshooting |
| [Linux Guide](docs/GUIDE.md)                  | ISO creation and USB installation  |
| [Compatibility](docs/COMPATIBILITE.md)        | Platform limitations               |
| [Catalogue](docs/CATALOGUE.md)                | Game catalogue format              |
| [NinoGames](integrations/ninogames/README.md) | Integration details                |

## Contributing

Contributions, suggestions and bug reports are welcome.

If you find a problem or have an idea:

1. Open an issue.
2. Describe the problem or proposed improvement.
3. Include relevant logs or screenshots when possible.

## License

See the repository for licensing information.

---

\<p align="center">
&#x20; \<strong>PLAIN OS\</strong>
&#x20; \<br />
&#x20; \<sub>Less noise. More gaming.\</sub>
\</p>

