import assert from 'node:assert';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const EXT_DIR = path.join(ROOT, 'qr-on-the-go');
const FIXTURES_DIR = path.join(__dirname, 'fixtures');
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const cleanUrl = (req.url || '/').split('?')[0];
      const rel = cleanUrl === '/' ? 'normal.html' : cleanUrl.replace(/^\/+/, '');
      const fullPath = path.join(FIXTURES_DIR, rel);
      if (!fullPath.startsWith(FIXTURES_DIR) || !fs.existsSync(fullPath)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      fs.createReadStream(fullPath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve);
      this.ws.addEventListener('error', reject);
    });
    this.ws.addEventListener('message', (evt) => {
      const msg = JSON.parse(evt.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    });
  }

  async send(method, params = {}) {
    await this.ready;
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evalExpr(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true
    });
    if (res.exceptionDetails) {
      throw new Error('Eval exception: ' + JSON.stringify(res.exceptionDetails));
    }
    return res.result ? res.result.value : undefined;
  }

  async pressCtrlC() {
    await this.send('Input.dispatchKeyEvent', {
      type: 'rawKeyDown',
      modifiers: 2, // Ctrl
      windowsVirtualKeyCode: 67,
      code: 'KeyC',
      key: 'c'
    });
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      modifiers: 2,
      windowsVirtualKeyCode: 67,
      code: 'KeyC',
      key: 'c'
    });
  }

  close() {
    try { this.ws.close(); } catch {}
  }
}

function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => resolve(JSON.parse(data)));
    }).on('error', reject);
  });
}

async function waitFor(fn, timeoutMs = 4000, stepMs = 60) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const val = await fn();
    if (val) return val;
    await new Promise((r) => setTimeout(r, stepMs));
  }
  throw new Error('Timed out waiting for condition');
}

async function main() {
  const { server, port } = await startStaticServer();
  const baseUrl = `http://127.0.0.1:${port}`;
  const cdpPort = 9345;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qr-e2e-'));

  const chrome = spawn(
    CHROME_PATH,
    [
      '--headless=new',
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${userDataDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--enable-unsafe-extension-debugging',
      `${baseUrl}/normal.html`
    ],
    { stdio: 'ignore' }
  );

  let browserClient = null;
  let pageClient = null;
  let swClient = null;
  let panelClient = null;

  try {
    const versionInfo = await waitFor(async () => {
      try {
        return await getJson(`http://127.0.0.1:${cdpPort}/json/version`);
      } catch {
        return null;
      }
    }, 10000);

    browserClient = new CDPClient(versionInfo.webSocketDebuggerUrl);
    const loadRes = await browserClient.send('Extensions.loadUnpacked', { path: EXT_DIR });
    const extId = loadRes.id;
    console.log('Extension loaded in Chrome with ID:', extId);

    const targets = await waitFor(async () => {
      try {
        const list = await getJson(`http://127.0.0.1:${cdpPort}/json/list`);
        const sw = list.find((t) => t.type === 'service_worker' && t.url.includes(extId));
        const pg = list.find((t) => t.type === 'page' && t.url.includes('normal.html'));
        if (sw && pg) return { sw, pg };
      } catch {}
      return null;
    }, 10000);

    swClient = new CDPClient(targets.sw.webSocketDebuggerUrl);
    pageClient = new CDPClient(targets.pg.webSocketDebuggerUrl);
    await pageClient.send('Page.enable');
    await pageClient.send('Runtime.enable');

    // Open sidepanel page in a second tab to observe live UI updates & test export
    const createdPanel = await browserClient.send('Target.createTarget', {
      url: `chrome-extension://${extId}/sidepanel/index.html`
    });
    const listAfterPanel = await getJson(`http://127.0.0.1:${cdpPort}/json/list`);
    const panelTarget = listAfterPanel.find((t) => t.id === createdPanel.targetId);
    assert(panelTarget, 'Sidepanel target must exist');
    panelClient = new CDPClient(panelTarget.webSocketDebuggerUrl);
    await panelClient.send('Runtime.enable');
    await waitFor(() => panelClient.evalExpr(`Boolean(document.getElementById('qr-input'))`));

    // Bring fixture page to front
    await pageClient.send('Page.bringToFront');

    async function getPanelInput() {
      return panelClient.evalExpr(`document.getElementById('qr-input').value`);
    }

    async function getSessionText() {
      return swClient.evalExpr(`new Promise(r => chrome.storage.session.get(['qrSessionState'], d => r(d.qrSessionState ? d.qrSessionState.currentText : '')))`);
    }

    async function navigateFixture(file) {
      await pageClient.send('Page.bringToFront');
      await pageClient.send('Page.navigate', { url: `${baseUrl}/${file}` });
      await waitFor(() => pageClient.evalExpr(`document.readyState === 'complete'`));
      await new Promise((r) => setTimeout(r, 120));
    }

    // 1. Normal text + clipboard preservation check on ALREADY-OPEN tab (no page reload needed!)
    await new Promise((r) => setTimeout(r, 350));
    await pageClient.evalExpr(`
      window.__normalCopyFired = false;
      window.__normalCopyPrevented = null;
      document.addEventListener('copy', (e) => {
        window.__normalCopyFired = true;
        window.__normalCopyPrevented = e.defaultPrevented;
      });
      const range = document.createRange();
      range.selectNodeContents(document.getElementById('plain-text'));
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    `);
    await pageClient.pressCtrlC();
    await waitFor(async () => (await getPanelInput()) === 'AWB-9876543210-IN');
    const copyCheck = await pageClient.evalExpr(`({ fired: window.__normalCopyFired, prevented: window.__normalCopyPrevented })`);
    assert.strictEqual(copyCheck.fired, true, 'Normal copy event must still fire');
    assert.strictEqual(copyCheck.prevented, false, 'Normal copy event must not be prevented');
    console.log('PASS: Normal text capture & native copy preservation');

    // 2. Unicode + multiline text
    await pageClient.evalExpr(`{
      const range = document.createRange();
      range.selectNodeContents(document.getElementById('unicode-multiline'));
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }`);
    await pageClient.pressCtrlC();
    const expectedMulti = 'Order: #481516\nRecipient: Aarav Sharma (आराव)\nStatus: Dispatched ✓';
    await waitFor(async () => (await getPanelInput()) === expectedMulti);
    console.log('PASS: Unicode & multiline capture preserved verbatim');

    // 3. Restricted copy & right-click fixture
    await navigateFixture('restricted-copy.html');
    await pageClient.evalExpr(`{
      const range = document.createRange();
      range.selectNodeContents(document.getElementById('restricted-target'));
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }`);
    await pageClient.pressCtrlC();
    await waitFor(async () => (await getPanelInput()) === 'TRACKING-DELHIVERY-55443322');
    console.log('PASS: Restricted copy-blocked page still captured cleanly');

    // 4. CSS user-select: none fixture (disabled by default -> enabled via storage/message -> disabled again)
    await navigateFixture('restricted-css.html');
    const defaultSelect = await pageClient.evalExpr(`getComputedStyle(document.getElementById('css-locked-text')).userSelect`);
    assert.strictEqual(defaultSelect, 'none', 'CSS selection override must be disabled by default');

    await swClient.evalExpr(`
      new Promise((resolve) => {
        chrome.storage.local.set({ enabledSelectionHosts: { '127.0.0.1': true } }, resolve);
      })
    `);
    await waitFor(async () => (await pageClient.evalExpr(`getComputedStyle(document.getElementById('css-locked-text')).userSelect`)) === 'text');
    await pageClient.evalExpr(`{
      const range = document.createRange();
      range.selectNodeContents(document.getElementById('css-locked-text'));
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }`);
    await pageClient.pressCtrlC();
    await waitFor(async () => (await getPanelInput()) === 'REF-CSS-LOCKED-90210');
    await swClient.evalExpr(`new Promise(r => chrome.storage.local.set({ enabledSelectionHosts: {} }, r))`);
    await waitFor(async () => (await pageClient.evalExpr(`getComputedStyle(document.getElementById('css-locked-text')).userSelect`)) === 'none');
    console.log('PASS: Optional per-site CSS text selection toggle (off by default, works when enabled)');

    // 5. Inputs, textarea, contenteditable & sensitive field protection
    await navigateFixture('inputs-and-sensitive.html');
    await pageClient.evalExpr(`
      const inp = document.getElementById('tracking-input');
      inp.focus();
      inp.setSelectionRange(0, inp.value.length);
    `);
    await pageClient.pressCtrlC();
    await waitFor(async () => (await getPanelInput()) === 'TRK-11223344');

    await pageClient.evalExpr(`
      const ta = document.getElementById('notes-textarea');
      ta.focus();
      ta.setSelectionRange(0, ta.value.length);
    `);
    await pageClient.pressCtrlC();
    await waitFor(async () => (await getPanelInput()) === 'Line A\nLine B');

    await pageClient.evalExpr(`
      const ed = document.getElementById('editable-box');
      ed.focus();
      const range = document.createRange();
      range.selectNodeContents(ed);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    `);
    await pageClient.pressCtrlC();
    await waitFor(async () => (await getPanelInput()) === 'Editable content block');

    // Now select password, OTP, and CVV -> none must overwrite current panel text
    for (const badId of ['pw-input', 'otp-input', 'cvv-input']) {
      await pageClient.evalExpr(`{
        const el = document.getElementById('${badId}');
        el.focus();
        el.setSelectionRange(0, el.value.length);
      }`);
      await pageClient.pressCtrlC();
      await new Promise((r) => setTimeout(r, 150));
      assert.strictEqual(await getPanelInput(), 'Editable content block', `${badId} must NOT be captured`);
    }
    console.log('PASS: Input/textarea/contenteditable captured; password/OTP/CVV ignored');

    // 6. Open Shadow DOM
    await navigateFixture('shadow-dom.html');
    await pageClient.evalExpr(`
      const sr = document.getElementById('host').shadowRoot;
      const inp = sr.getElementById('shadow-input');
      inp.focus();
      inp.setSelectionRange(0, inp.value.length);
    `);
    await pageClient.pressCtrlC();
    await waitFor(async () => (await getPanelInput()) === 'SHADOW-INPUT-9900');
    console.log('PASS: Open Shadow DOM selection captured');

    // 7. Iframe child selection
    await navigateFixture('iframe-parent.html');
    // Select inside iframe and dispatch Ctrl+C inside the iframe target or focused iframe
    await pageClient.evalExpr(`
      const frame = document.getElementById('child-frame');
      frame.focus();
      const fdoc = frame.contentDocument;
      const fwin = frame.contentWindow;
      const range = fdoc.createRange();
      range.selectNodeContents(fdoc.getElementById('iframe-text'));
      const sel = fwin.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    `);
    await pageClient.pressCtrlC();
    await waitFor(async () => (await getPanelInput()) === 'IFRAME-CHILD-TEXT-2026');
    console.log('PASS: Supported iframe selection captured');

    // 8. Dynamic SPA + rapid consecutive Ctrl+C
    await navigateFixture('dynamic-spa.html');
    await waitFor(() => pageClient.evalExpr(`document.getElementById('mount').textContent === 'DYNAMIC-SPA-TOKEN-31415'`));
    await pageClient.evalExpr(`{
      const range = document.createRange();
      range.selectNodeContents(document.getElementById('mount'));
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }`);
    await pageClient.pressCtrlC();
    await pageClient.evalExpr(`document.getElementById('render-btn').click()`);
    await pageClient.evalExpr(`{
      const range = document.createRange();
      range.selectNodeContents(document.getElementById('late-node'));
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }`);
    await pageClient.pressCtrlC();
    await waitFor(async () => (await getPanelInput()) === 'UPDATED-SPA-NODE-27182');
    console.log('PASS: Dynamic SPA + rapid consecutive Ctrl+C');

    // 9. Sidepanel UI: capacity error, dark mode white QR surface, Clear, and 1024x1024 PNG decode
    await panelClient.send('Page.bringToFront');
    await panelClient.evalExpr(`{
      const inp = document.getElementById('qr-input');
      inp.value = 'X'.repeat(3500);
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    }`);
    await waitFor(() => panelClient.evalExpr(`!document.getElementById('error-state').hidden`));
    const errHiddenCanvas = await panelClient.evalExpr(`document.getElementById('qr-canvas').hidden && document.getElementById('download-btn').disabled`);
    assert.strictEqual(errHiddenCanvas, true, 'Oversized text must show error and disable export without truncation');

    // Valid Unicode + URL -> Dark mode -> Export 1024x1024 PNG & decode with independent Python decoder
    const testPayload = 'https://example.com/awb?id=998877&msg=नमस्ते';
    await panelClient.evalExpr(`{
      const inp = document.getElementById('qr-input');
      inp.value = ${JSON.stringify(testPayload)};
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    }`);
    await waitFor(() => panelClient.evalExpr(`!document.getElementById('qr-canvas').hidden && !document.getElementById('download-btn').disabled`));

    // Switch to Dark theme and verify QR frame stays white (#ffffff) and Unicode disables barcode with note
    await panelClient.evalExpr(`document.querySelector('[data-theme="dark"]').click()`);
    const frameBg = await panelClient.evalExpr(`getComputedStyle(document.getElementById('qr-frame')).backgroundColor`);
    assert.strictEqual(frameBg, 'rgb(255, 255, 255)', 'QR preview frame must remain pure white in dark mode');
    const unicodeBarcodeState = await panelClient.evalExpr(`({
      sectionHidden: document.getElementById('barcode-section').hidden,
      canvasHidden: document.getElementById('barcode-canvas').hidden,
      noteHidden: document.getElementById('barcode-note').hidden,
      dlDisabled: document.getElementById('download-barcode-btn').disabled,
      cpDisabled: document.getElementById('copy-barcode-btn').disabled
    })`);
    assert.deepStrictEqual(unicodeBarcodeState, {
      sectionHidden: false,
      canvasHidden: true,
      noteHidden: false,
      dlDisabled: true,
      cpDisabled: true
    });

    // Single-line ASCII tracking ID renders white Code 128 barcode in dark mode + decodes via PNG decoder
    const barcodePayload = 'AWB-9876543210-IN';
    await panelClient.evalExpr(`{
      const inp = document.getElementById('qr-input');
      inp.value = ${JSON.stringify(barcodePayload)};
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    }`);
    await waitFor(() => panelClient.evalExpr(`!document.getElementById('barcode-canvas').hidden && !document.getElementById('download-barcode-btn').disabled`));
    const barcodeBg = await panelClient.evalExpr(`getComputedStyle(document.getElementById('barcode-frame')).backgroundColor`);
    assert.strictEqual(barcodeBg, 'rgb(255, 255, 255)', 'Barcode preview frame must remain pure white in dark mode');

    const bcPngB64 = await panelClient.evalExpr(`
      new Promise((resolve) => {
        const bc = window.BarcodeEncoder.encode(document.getElementById('qr-input').value);
        const c = document.createElement('canvas');
        window.BarcodeEncoder.renderToCanvas(c, bc, { widthPx: 1024, heightPx: 320, quietModules: 10, padY: 36 });
        resolve(c.toDataURL('image/png').split(',')[1]);
      })
    `);
    const tmpBcPng = path.join(os.tmpdir(), 'barcode-on-the-go-test.png');
    fs.writeFileSync(tmpBcPng, Buffer.from(bcPngB64, 'base64'));
    const decodedBc = execFileSync('python', [path.join(__dirname, 'barcode_png_decoder.py'), tmpBcPng], { encoding: 'utf8' });
    fs.unlinkSync(tmpBcPng);
    assert(decodedBc.includes(`'text': '${barcodePayload}'`), 'Decoded Code 128 PNG must match input verbatim');
    console.log('PASS: Code 128 barcode rendered below QR, dark mode white surface, and PNG decoded:', decodedBc.trim());

    // Restore testPayload for QR 1024x1024 PNG check
    await panelClient.evalExpr(`{
      const inp = document.getElementById('qr-input');
      inp.value = ${JSON.stringify(testPayload)};
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    }`);
    await waitFor(() => panelClient.evalExpr(`!document.getElementById('qr-canvas').hidden && document.getElementById('barcode-canvas').hidden`));

    // Generate 1024x1024 PNG directly via sidepanel's QREncoder and decode with Python decoder
    const pngBase64 = await panelClient.evalExpr(`
      new Promise((resolve) => {
        const qr = window.QREncoder.encode(document.getElementById('qr-input').value, 'M');
        const c = document.createElement('canvas');
        window.QREncoder.renderToCanvas(c, qr, { sizePx: 1024, quietModules: 4 });
        resolve(c.toDataURL('image/png').split(',')[1]);
      })
    `);
    const tmpPng = path.join(os.tmpdir(), 'qr-on-the-go-test-1024.png');
    fs.writeFileSync(tmpPng, Buffer.from(pngBase64, 'base64'));
    const decodedOut = execFileSync('python', [path.join(__dirname, 'qr_png_decoder.py'), tmpPng], { encoding: 'utf8' });
    fs.unlinkSync(tmpPng);
    assert(decodedOut.includes("'width': 1024, 'height': 1024"), 'Exported PNG must be 1024x1024');
    assert(decodedOut.includes(testPayload), 'Decoded QR PNG text must match input payload exactly');
    console.log('PASS: 1024x1024 PNG export verified & decoded byte-for-byte:', decodedOut.trim());

    // Clear action
    await panelClient.evalExpr(`document.getElementById('clear-btn').click()`);
    await waitFor(() => panelClient.evalExpr(`!document.getElementById('empty-state').hidden && document.getElementById('qr-input').value === '' && document.getElementById('barcode-section').hidden`));
    console.log('PASS: Clear button resets input, hides barcode section, and shows empty state');

    // Session restore on panel reload (simulating reopening panel / SW restart)
    await panelClient.evalExpr(`{
      const inp = document.getElementById('qr-input');
      inp.value = 'PERSIST-SESSION-777';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    }`);
    await new Promise((r) => setTimeout(r, 200));
    await panelClient.send('Page.reload');
    await waitFor(() => panelClient.evalExpr(`document.getElementById('qr-input') && document.getElementById('qr-input').value === 'PERSIST-SESSION-777'`));
    console.log('PASS: Session QR restored when panel reopens');

    // Verify Chrome's native sidePanel API reports active behavior
    const panelBehavior = await swClient.evalExpr(`chrome.sidePanel.getPanelBehavior()`);
    assert.strictEqual(panelBehavior.openPanelOnActionClick, true);
    console.log('PASS: chrome.sidePanel.openPanelOnActionClick is enabled');

    // 10. Multi-tab switching + closed panel capture -> reopen restore + long text PNG decode
    const tab2Created = await browserClient.send('Target.createTarget', { url: `${baseUrl}/normal.html` });
    const listWithTab2 = await getJson(`http://127.0.0.1:${cdpPort}/json/list`);
    const tab2Target = listWithTab2.find((t) => t.id === tab2Created.targetId);
    const tab2Client = new CDPClient(tab2Target.webSocketDebuggerUrl);
    await tab2Client.send('Page.enable');
    await tab2Client.send('Runtime.enable');
    await waitFor(() => tab2Client.evalExpr(`document.readyState === 'complete'`));
    await tab2Client.send('Page.bringToFront');
    await tab2Client.evalExpr(`{
      const range = document.createRange();
      range.selectNodeContents(document.getElementById('url-text'));
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }`);
    await tab2Client.pressCtrlC();
    await waitFor(async () => (await getPanelInput()) === 'https://example.com/track?id=ORD-2026-0042&ref=alpha');
    console.log('PASS: Multi-tab Ctrl+C updates active panel');

    // Close panel tab (closed panel state), capture on Tab 2, verify session storage + reopen
    await browserClient.send('Target.closeTarget', { targetId: panelTarget.id });
    panelClient.close();
    panelClient = null;
    await new Promise((r) => setTimeout(r, 150));
    await tab2Client.send('Page.bringToFront');

    await tab2Client.evalExpr(`{
      const range = document.createRange();
      range.selectNodeContents(document.getElementById('plain-text'));
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }`);
    await tab2Client.pressCtrlC();
    await waitFor(async () => (await getSessionText()) === 'AWB-9876543210-IN');

    // Reopen panel and verify captured text + Light theme toggle + 1800-char long QR decode
    const reopened = await browserClient.send('Target.createTarget', {
      url: `chrome-extension://${extId}/sidepanel/index.html`
    });
    const listReopened = await getJson(`http://127.0.0.1:${cdpPort}/json/list`);
    const reopenedTarget = listReopened.find((t) => t.id === reopened.targetId);
    panelClient = new CDPClient(reopenedTarget.webSocketDebuggerUrl);
    await panelClient.send('Runtime.enable');
    await waitFor(async () => (await getPanelInput()) === 'AWB-9876543210-IN');

    await panelClient.evalExpr(`document.querySelector('[data-theme="light"]').click()`);
    assert.strictEqual(await panelClient.evalExpr(`document.documentElement.getAttribute('data-theme')`), 'light');

    const longText = 'LONG-QR-ITEM-' + 'A1B2C3D4E5'.repeat(180);
    await panelClient.evalExpr(`{
      const inp = document.getElementById('qr-input');
      inp.value = ${JSON.stringify(longText)};
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    }`);
    await waitFor(() => panelClient.evalExpr(`!document.getElementById('qr-canvas').hidden`));
    const longPngB64 = await panelClient.evalExpr(`
      new Promise((resolve) => {
        const qr = window.QREncoder.encode(document.getElementById('qr-input').value, 'M');
        const c = document.createElement('canvas');
        window.QREncoder.renderToCanvas(c, qr, { sizePx: 1024, quietModules: 4 });
        resolve(c.toDataURL('image/png').split(',')[1]);
      })
    `);
    const tmpLongPng = path.join(os.tmpdir(), 'qr-on-the-go-long-1024.png');
    fs.writeFileSync(tmpLongPng, Buffer.from(longPngB64, 'base64'));
    const decodedLong = execFileSync('python', [path.join(__dirname, 'qr_png_decoder.py'), tmpLongPng], { encoding: 'utf8' });
    fs.unlinkSync(tmpLongPng);
    assert(decodedLong.includes(longText), 'Long 1813-char QR PNG must decode verbatim');
    tab2Client.close();
    console.log('PASS: Closed-panel capture, panel reopen restore, light theme, and 1813-char QR PNG decode');

    console.log('\nALL CHROME E2E TESTS PASSED!');
  } finally {
    if (panelClient) panelClient.close();
    if (pageClient) pageClient.close();
    if (swClient) swClient.close();
    if (browserClient) browserClient.close();
    chrome.kill();
    server.close();
    setTimeout(() => {
      try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
    }, 600);
  }
}

main().catch((err) => {
  console.error('E2E FAILED:', err);
  process.exit(1);
});
