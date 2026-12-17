# QR On The Go

A lightweight, offline-first Chrome Extension (Manifest V3) that converts selected webpage text or manual input into a scannable QR code inside Chrome's native Side Panel.

Zero build tools, zero external dependencies, and zero internet access required on the target PC.

## Requirements

- Google Chrome 116 or newer (or a Chromium-based browser supporting `chrome.sidePanel`).
- No Node.js, Python, npm, or external services required to install or run the extension.

## Installation (Unpacked / Any PC)

1. Copy the `qr-on-the-go/` folder (or extract `qr-on-the-go.zip` into a folder) on the target PC.
2. Open Google Chrome and navigate to `chrome://extensions`.
3. Turn on **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the folder containing `manifest.json` (`qr-on-the-go/`).
5. (Optional) Pin **QR On The Go** to the Chrome toolbar, and enable **Allow access to file URLs** in extension details if you want `Ctrl+C` capture on local `.html` files.

## How to Use

### Automatic Capture (`Ctrl+C` / `Cmd+C`)

1. Select text on any supported webpage (including inputs, textareas, `contenteditable` elements, open Shadow DOM, and supported iframes).
2. Press `Ctrl+C` (Windows/Linux) or `Cmd+C` (macOS).
3. Your normal copy operation works untouched, and the extension reads the DOM selection directly before page copy handlers can block it.
4. If the Side Panel is open, the QR updates immediately. If it is closed, the extension attempts to open the native Side Panel automatically; if Chrome's user-gesture check blocks automatic opening, a `QR` badge appears on the toolbar icon and you can open the panel immediately via `Alt+Q` or by clicking the toolbar icon.

### Manual Generation & Actions

- Open the Side Panel anytime via the toolbar icon or `Alt+Q`.
- Type or paste any text, URL, tracking/AWB number, phone number, multiline text, or Unicode text.
- **Download QR PNG**: Exports a crisp, black-on-white `1024 x 1024` pixel QR PNG with a 4-module quiet zone.
- **Copy QR Image**: Copies the `1024 x 1024` QR PNG directly to the clipboard.
- **Barcode (Code 128)**: Automatically generates a crisp Code 128 barcode directly below the QR code for single-line printable ASCII inputs up to 64 characters (with Code C optimization for numeric runs), with dedicated **Download** (`1024 x 320` PNG) and **Copy** buttons. For multiline, non-ASCII Unicode, or longer inputs, the barcode is hidden with a brief note while the QR code continues working normally.
- **Copy Text**: Copies the exact input text to the clipboard.
- **Clear**: Clears the current input, QR/barcode previews, and session state.

### Quick Settings (Gear Icon)

- **Auto-generate on Ctrl+C**: Toggle automatic capture on copy shortcut (ON by default).
- **Auto-open side panel**: Toggle automatic side panel opening attempt on capture (ON by default).
- **Enable text selection on this site**: Optional per-hostname override for sites that disable selection via CSS `user-select: none` (OFF by default).
- **Theme**: `System` / `Light` / `Dark` (QR preview stays pure white in all themes).
- **QR error correction**: `L` / `M` (default) / `Q` / `H`.
- **Reset settings**: Restores all defaults and clears per-site selection overrides.

## Architecture

- `manifest.json`: Manifest V3 configuration (`sidePanel`, `storage`, `Alt+Q` command, `<all_urls>` `document_start` content script).
- `background/service-worker.js`: Coordinates `chrome.sidePanel`, `chrome.storage.session`, `Alt+Q` command, and fallback toolbar badge.
- `content/selection-utils.js` & `content/content-script.js`: Capture-phase DOM selection reader and sensitive-field filter.
- `sidepanel/index.html`, `styles.css`, `app.js`: Native Side Panel UI and 1024x1024 PNG exporter.
- `lib/qrcode.min.js`: Self-contained offline ISO/IEC 18004 QR encoder (Versions 1–40, L/M/Q/H, Numeric/Alphanumeric/UTF-8 Byte).
- `lib/barcode.min.js`: Self-contained offline ISO/IEC 15417 Code 128 barcode encoder (Code B/C optimization, printable ASCII up to 64 chars).

## Known Limitations

- **Protected Browser Pages**: Chrome restricts extensions from running on `chrome://`, `edge://`, `chrome-extension://`, and Chrome Web Store pages.
- **Side Panel Auto-Open Gesture Rules**: Chrome enforces strict user-activation checks on `chrome.sidePanel.open()`. When triggered from a webpage `Ctrl+C` event while the panel is closed, Chrome may reject automatic opening; in that case, the captured text is preserved in session storage, a `QR` badge is shown on the toolbar icon, and pressing `Alt+Q` or clicking the icon opens the panel immediately with the ready QR code.
- **Closed Shadow DOM & Cross-Origin Restricted Frames**: Content inside `mode: "closed"` shadow roots cannot be accessed by content scripts.
- **Local `file://` Pages**: Requires enabling **Allow access to file URLs** in `chrome://extensions` -> Details.
