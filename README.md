# QR On The Go

A lightweight, 100% offline Chrome Extension (Manifest V3) that converts selected webpage text or manual input into a scannable QR code in Chrome's native Side Panel.

Zero external dependencies or build steps are required on the target PC.

## Quick Install (from Release)

1. Download `qr-on-the-go.zip` from the [Latest Release](https://github.com/SoumyA16-git/qr-on-the-go/releases/latest) and extract it to a folder.
2. Open Google Chrome (`116+`) and go to `chrome://extensions`.
3. Enable **Developer mode** (top right).
4. Click **Load unpacked** and select the extracted folder (the one containing `manifest.json`).

For full usage, permissions, and privacy details, see [qr-on-the-go/README.md](qr-on-the-go/README.md) and [qr-on-the-go/PRIVACY.md](qr-on-the-go/PRIVACY.md).

## Repository Structure

- `qr-on-the-go/` — Ready-to-load unpacked Chrome Extension (Manifest V3, zero dependencies).
- `tests/` — Node unit tests, independent Python QR PNG decoder, local HTML fixtures, and Chrome CDP end-to-end tests.

## Running Tests (Optional Development Checks)

```bash
node tests/unit-tests.js
node tests/browser-e2e.mjs
```
