# Privacy Policy — QR On The Go

**QR On The Go** is designed to be completely offline and privacy-first.

## Data Processing

- **100% Local Processing**: All text capture and QR code generation happen locally inside your browser using the bundled `lib/qrcode.min.js` encoder.
- **No Network Requests**: The extension makes zero external API calls, zero analytics requests, and zero telemetry uploads.
- **No Clipboard Snooping**: On `Ctrl+C` / `Cmd+C`, the extension reads your active DOM selection directly only at the moment you press the copy shortcut. It never monitors your clipboard in the background and never modifies or replaces copied clipboard content.
- **Sensitive Field Protection**: The extension refuses to capture text from `<input type="password">`, fields with sensitive `autocomplete` tokens (`current-password`, `new-password`, `one-time-code`, `cc-number`, `cc-csc`, etc.), and detected OTP/PIN/CVV/secret inputs.

## Permissions Explained

- **`sidePanel`**: Required to display the QR code inside Chrome's native Side Panel.
- **`scripting`**: Used only when the extension is installed or updated/reloaded to attach the local selection listener to already-open tabs so you do not need to refresh open pages.
- **`storage`**:
  - `chrome.storage.local` stores your preferences (theme, error correction level, auto-generate/auto-open toggles, and optional per-site text selection overrides).
  - `chrome.storage.session` temporarily holds the active QR text during your current browsing session and is automatically cleared when the browser closes.
  - Each Chrome profile maintains isolated settings and session data.
- **All Websites (`<all_urls>` content script)**: Required so `Ctrl+C` / `Cmd+C` can capture selected text directly from the webpage DOM across ordinary and copy-restricted sites without relying on background clipboard access or external services. Content scripts only activate when you press the copy shortcut (or when you explicitly enable text selection for a specific site).
