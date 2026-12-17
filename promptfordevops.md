# Project: QR On The Go — Chrome Extension

Act as a senior Chrome extension developer and an experienced UI/UX designer.

Build a complete, production-ready Chrome extension named "QR On The Go" that instantly converts selected webpage text into a QR code using Chrome's native Side Panel.

Do not just create a prototype or development plan. Implement the complete working extension.

## 1. Technology Stack

- Chrome Extension Manifest V3
- HTML5
- Vanilla JavaScript (ES6+)
- Vanilla CSS
- Chrome Side Panel API
- Chrome Storage API
- Locally bundled QR code generation library
- Background service worker
- Content scripts

Keep the architecture lightweight.

Do not use React, Tailwind CSS, unnecessary frameworks, external APIs, backend servers or databases.

Everything must work completely offline.

## 2. Primary Workflow

1. The user opens any supported website.
2. The user selects any text using their mouse or keyboard.
3. The user presses Ctrl+C.
4. The extension detects the selected text.
5. Chrome's native side panel opens automatically.
6. The selected text appears inside the text input.
7. A valid, scannable QR code is generated immediately.

There must be no additional confirmation or Generate button required.

If the side panel is already open, update the existing QR code instantly without reopening the panel.

Preserve the browser's normal copy functionality.

Do not interfere with the clipboard or replace copied text.

## 3. Restricted Website Support

The extension must work on ordinary websites that use:

- JavaScript-based right-click restrictions.
- Disabled copy and paste events.
- Custom clipboard handlers.
- Dynamically rendered content.
- Single-page applications.
- Text inside supported iframes.
- Custom web components.
- CSS-based text selection restrictions, where feasible.

Do not depend on the browser clipboard to retrieve selected text.

Retrieve user-selected text directly from the DOM before website copy handlers can interfere.

Use:

- document_start content script injection.
- Isolated execution world.
- Capture-phase keyboard event listeners.
- window.getSelection().
- selectionStart and selectionEnd for supported input fields.
- Appropriate selection handling inside open Shadow DOM.

Provide an optional "Enable text selection on this site" feature for websites that disable selection using CSS.

Keep this feature disabled by default.

Do not globally disable website JavaScript or break website functionality.

Do not capture password fields, OTP fields or other detected sensitive input fields.

Respect Chrome's browser-level security boundaries. Do not attempt to bypass protected browser pages, extension pages or access restrictions.

## 4. Chrome Side Panel Integration

Use the official chrome.sidePanel API.

Do not build a fake side panel using an injected HTML overlay.

Requirements:

- Automatically open the native side panel on Ctrl+C when valid text is selected.
- Open the side panel when the toolbar icon is clicked.
- Keep the panel available when switching between supported websites.
- Update QR data without reloading the panel.
- Restore the most recent QR data when the panel is reopened during the browsing session.
- Support Chrome 116 and above.

Handle the user-gesture requirements of chrome.sidePanel.open() correctly.

Send a runtime message directly from the trusted keyboard event to the background service worker.

Attempt to open the side panel immediately using the sender tab's windowId before awaiting unrelated asynchronous operations.

Do not assume that Chrome will always grant user activation.

If automatic opening is rejected:
- Preserve the captured QR data.
- Allow the user to open the panel through the toolbar.
- Provide an alternative configurable keyboard shortcut, defaulting to Alt+Q where available.

Prevent duplicate events and repeated panel-opening requests.

## 5. Manual QR Generation

Users must also be able to open the extension manually and enter their own content.

Support:

- Plain text
- Website URLs
- Tracking numbers
- AWB numbers
- Mobile numbers
- Email addresses
- IDs and reference numbers
- Unicode characters
- Multiline text
- Special characters

Generate or update the QR code automatically whenever the input changes.

Use a small debounce to prevent unnecessary rendering.

Preserve the exact original text, including whitespace, line breaks and special characters.

Do not automatically modify or shorten URLs.

Show an appropriate error when the content exceeds QR code capacity. Never silently truncate user data.

## 6. Core Features

### Automatic QR Generation

- Ctrl+C detection.
- Cmd+C support on macOS.
- Instant selected-text capture.
- Automatic side panel opening.
- Real-time QR code updates.
- Ignore empty selections.
- Ignore repeated keyboard events.

### QR Code Actions

- Download QR as a high-resolution PNG.
- Copy QR image to clipboard.
- Copy original text.
- Clear current content.
- Show character count.

Generate downloadable PNG files at 1024 x 1024 pixels.

Maintain the original QR module grid, proper quiet zone, sharp pixel edges and maximum scan reliability.

Use black QR modules on a pure white background by default.

### Quick Settings

Add a small settings button in the header.

Settings:

- Auto-generate on Ctrl+C: ON/OFF.
- Auto-open side panel: ON/OFF.
- Theme: System / Light / Dark.
- QR error correction: L / M / Q / H.
- Reset settings.

Default error correction level: M.

When automatic generation is disabled, manual generation must continue working.

Store preferences using chrome.storage.local.

Keep temporary QR content in session storage.

Each Chrome profile must have independent settings and QR data.

## 7. UI/UX Design

The interface must look professionally hand-designed by a human designer.

It must NOT look like an AI-generated SaaS dashboard.

### Design Direction

- Minimal desktop utility.
- Native Chrome-inspired visual language.
- Clean and compact layout.
- Neutral monochromatic color palette.
- System font stack.
- Consistent alignment and spacing.
- Thin, subtle borders.
- Small border radius of 4px to 6px.
- Responsive layout for narrow side panels.
- Comfortable light and dark modes.

### Strictly Avoid

- Gradients.
- Glassmorphism.
- Neon colors.
- Excessive shadows.
- Oversized headings.
- Unnecessary animations.
- Decorative illustrations.
- Marketing slogans.
- Excessively rounded cards.
- Unnecessary badges.
- Dashboard-style layouts.
- Empty decorative sections.
- Emojis inside the interface.

### Panel Layout

Header:
- Small QR icon.
- Extension name: QR On The Go.
- Settings icon aligned to the right.

Input Section:
- Label: Text or URL.
- Multiline editable text input.
- Character count.
- Small Clear action.

QR Preview:
- Centered QR code.
- White background even in dark mode.
- Proper internal spacing.
- Responsive square preview area.

Action Section:
- Download PNG.
- Copy QR Image.
- Copy Text.

Footer:
- Auto-generate on Ctrl+C toggle.
- Small keyboard shortcut hint.

Do not add navigation tabs, onboarding pages, login screens, promotional banners or unnecessary pages.

## 8. Empty and Error States

When no text is available, display a simple empty state:

"Select text and press Ctrl+C, or enter text above."

Do not generate a QR code for empty content.

Display small, non-intrusive feedback messages:

- QR image copied.
- Text copied.
- QR downloaded.
- Content exceeds QR capacity.
- Automatic opening unavailable.

Handle all errors gracefully without crashing.

## 9. Performance Requirements

- Lightweight and fast startup.
- Immediate QR updates.
- Minimal memory consumption.
- No continuous DOM scanning.
- No unnecessary polling or timers.
- No permanent background processing.
- No unnecessary network requests.
- Compatibility with dynamically updated websites.
- Efficient event listeners.
- Proper service worker lifecycle handling.

Use Manifest V3 best practices.

## 10. Privacy and Security

The extension must be privacy-first.

- Process all QR text locally.
- Never upload selected text.
- No analytics.
- No telemetry.
- No advertisements.
- No external QR generation services.
- No persistent clipboard monitoring.
- No remote executable scripts.
- No browsing history collection.
- No storage of passwords or sensitive input.

Only process selected content when the user intentionally triggers QR generation.

Request only necessary Chrome permissions.

Explain why broad website access is required for automatic selected-text capture.

Use textContent and safe DOM operations instead of inserting untrusted content through innerHTML.

## 11. Project Structure

qr-on-the-go/
├── manifest.json
├── background/
│   └── service-worker.js
├── content/
│   ├── content-script.js
│   └── selection-utils.js
├── sidepanel/
│   ├── index.html
│   ├── styles.css
│   └── app.js
├── lib/
│   └── qrcode.min.js
├── icons/
│   ├── icon16.png
│   ├── icon32.png
│   ├── icon48.png
│   └── icon128.png
├── tests/
├── README.md
└── PRIVACY.md

You may refine this structure if necessary, but avoid unnecessary architectural complexity.

## 12. Icon Design

Create a professional extension icon.

- Minimal QR-inspired symbol.
- Black and white color palette.
- Recognizable at 16px.
- No gradients.
- No text inside the icon.
- Clean geometric construction.

## 13. Testing Requirements

Test the extension against:

- Normal websites.
- Websites that disable right-click.
- Websites that block copy events.
- Websites that disable text selection using CSS.
- Input fields and textareas.
- Contenteditable elements.
- Dynamically rendered websites.
- Supported iframes.
- Multiple tabs and browser windows.
- Unicode and multiline text.
- Very long text.
- Rapid consecutive Ctrl+C events.
- Side panel closed and open states.
- Light and dark themes.
- Browser service worker suspension and restart.

Create local HTML test fixtures for restricted website behavior.

Verify generated QR codes using a QR decoder, including downloaded PNG files.

Verify that normal copy behavior is unaffected.

Do not claim that a test passed unless it was actually performed.

## 14. Final Deliverables

Deliver:

- Complete working source code.
- Valid Manifest V3 configuration.
- Production-ready extension icons.
- Fully functional native side panel.
- Offline QR generation.
- Complete installation instructions.
- Privacy documentation.
- Test results and known limitations.
- A ZIP package ready for distribution.

The extension must be installable directly through:

chrome://extensions
→ Developer mode
→ Load unpacked

No build process, backend configuration or API key should be required by the end user.

Prioritize reliability, simplicity, privacy and scan accuracy.

Do not overengineer this project.