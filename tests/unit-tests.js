'use strict';

const assert = require('assert');
const QREncoder = require('../qr-on-the-go/lib/qrcode.min.js');
const BarcodeEncoder = require('../qr-on-the-go/lib/barcode.min.js');
const SelectionUtils = require('../qr-on-the-go/content/selection-utils.js');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('PASS:', name);
  } catch (err) {
    console.error('FAIL:', name, err);
    process.exitCode = 1;
  }
}

test('QREncoder encodes plain text, URLs, numeric, and UTF-8 multiline', () => {
  const cases = [
    ['AWB-1234567890', 'M'],
    ['https://example.com/path?a=1&b=2#hash', 'M'],
    ['987654321012345', 'L'],
    ['Line 1\nLine 2 — नमस्ते 🚀', 'H']
  ];
  for (const [text, ecc] of cases) {
    const qr = QREncoder.encode(text, ecc);
    assert(qr.version >= 1 && qr.version <= 40);
    assert.strictEqual(qr.size, qr.version * 4 + 17);
    assert.strictEqual(qr.modules.length, qr.size * qr.size);
    assert.strictEqual(qr.ecc, ecc);
  }
});

test('QREncoder preserves exact whitespace without trimming', () => {
  const a = QREncoder.encode('  hello  \n', 'M');
  const b = QREncoder.encode('hello', 'M');
  assert.notDeepStrictEqual(Array.from(a.modules), Array.from(b.modules));
});

test('QREncoder throws CAPACITY_EXCEEDED instead of truncating oversized input', () => {
  const huge = 'Z'.repeat(5000);
  assert.throws(
    () => QREncoder.encode(huge, 'M'),
    (err) => err && err.code === 'CAPACITY_EXCEEDED'
  );
});

test('QREncoder rejects empty input', () => {
  assert.throws(() => QREncoder.encode('', 'M'));
});

test('isCopyShortcut detects Ctrl+C and Cmd+C only and ignores repeats/modifiers', () => {
  assert.strictEqual(SelectionUtils.isCopyShortcut({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, code: 'KeyC', key: 'c', repeat: false }), true);
  assert.strictEqual(SelectionUtils.isCopyShortcut({ ctrlKey: false, metaKey: true, altKey: false, shiftKey: false, code: 'KeyC', key: 'c', repeat: false }), true);
  assert.strictEqual(SelectionUtils.isCopyShortcut({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, code: 'KeyC', key: 'c', repeat: true }), false);
  assert.strictEqual(SelectionUtils.isCopyShortcut({ ctrlKey: true, metaKey: false, altKey: true, shiftKey: false, code: 'KeyC', key: 'c', repeat: false }), false);
  assert.strictEqual(SelectionUtils.isCopyShortcut({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: true, code: 'KeyC', key: 'c', repeat: false }), false);
  assert.strictEqual(SelectionUtils.isCopyShortcut({ ctrlKey: true, metaKey: true, altKey: false, shiftKey: false, code: 'KeyC', key: 'c', repeat: false }), false);
  assert.strictEqual(SelectionUtils.isCopyShortcut({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, code: 'KeyV', key: 'v', repeat: false }), false);
});

function makeMockElement(opts) {
  const attrs = opts.attrs || {};
  return {
    nodeType: 1,
    tagName: opts.tagName || 'INPUT',
    type: opts.type || 'text',
    value: opts.value || '',
    selectionStart: opts.selectionStart,
    selectionEnd: opts.selectionEnd,
    isContentEditable: Boolean(opts.isContentEditable),
    parentElement: opts.parentElement || null,
    shadowRoot: opts.shadowRoot || null,
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
    },
    getRootNode() {
      return opts.rootNode || null;
    }
  };
}

test('isSensitiveElement blocks passwords, OTPs, CVVs, but allows tracking/pincode IDs', () => {
  assert.strictEqual(SelectionUtils.isSensitiveElement(makeMockElement({ tagName: 'INPUT', attrs: { type: 'password' } })), true);
  assert.strictEqual(SelectionUtils.isSensitiveElement(makeMockElement({ tagName: 'INPUT', attrs: { autocomplete: 'one-time-code' } })), true);
  assert.strictEqual(SelectionUtils.isSensitiveElement(makeMockElement({ tagName: 'INPUT', attrs: { name: 'otp_code' } })), true);
  assert.strictEqual(SelectionUtils.isSensitiveElement(makeMockElement({ tagName: 'INPUT', attrs: { name: 'cvv' } })), true);
  assert.strictEqual(SelectionUtils.isSensitiveElement(makeMockElement({ tagName: 'INPUT', attrs: { name: 'user_pin' } })), true);

  // Legitimate fields must NOT be blocked
  assert.strictEqual(SelectionUtils.isSensitiveElement(makeMockElement({ tagName: 'INPUT', attrs: { name: 'tracking_id' } })), false);
  assert.strictEqual(SelectionUtils.isSensitiveElement(makeMockElement({ tagName: 'INPUT', attrs: { name: 'awb_number' } })), false);
  assert.strictEqual(SelectionUtils.isSensitiveElement(makeMockElement({ tagName: 'INPUT', attrs: { name: 'pincode' } })), false);
  assert.strictEqual(SelectionUtils.isSensitiveElement(makeMockElement({ tagName: 'INPUT', attrs: { name: 'order_reference' } })), false);
});

test('extractSelectionText handles input, shadow input, window selection, and sensitive blocks', () => {
  const normalInput = makeMockElement({
    tagName: 'INPUT',
    attrs: { type: 'text', name: 'tracking_id' },
    value: 'TRK-998877',
    selectionStart: 0,
    selectionEnd: 10
  });
  const doc1 = { activeElement: normalInput };
  assert.deepStrictEqual(SelectionUtils.extractSelectionText({}, doc1), {
    text: 'TRK-998877',
    blockedSensitive: false
  });

  const pwInput = makeMockElement({
    tagName: 'INPUT',
    attrs: { type: 'password' },
    value: 'Secret123',
    selectionStart: 0,
    selectionEnd: 9
  });
  const doc2 = { activeElement: pwInput };
  assert.deepStrictEqual(SelectionUtils.extractSelectionText({}, doc2), {
    text: '',
    blockedSensitive: true
  });

  // Open Shadow DOM nested activeElement
  const shadowInput = makeMockElement({
    tagName: 'INPUT',
    attrs: { type: 'text' },
    value: 'SHADOW-42',
    selectionStart: 0,
    selectionEnd: 9
  });
  const host = makeMockElement({
    tagName: 'DIV',
    shadowRoot: { activeElement: shadowInput }
  });
  const doc3 = { activeElement: host };
  assert.deepStrictEqual(SelectionUtils.extractSelectionText({}, doc3), {
    text: 'SHADOW-42',
    blockedSensitive: false
  });

  // Preserves exact leading/trailing newlines if non-whitespace exists, rejects whitespace-only
  const winWhitespace = { getSelection: () => ({ toString: () => '   \n\t  ' }) };
  assert.deepStrictEqual(SelectionUtils.extractSelectionText(winWhitespace, { activeElement: null }), {
    text: '',
    blockedSensitive: false
  });

  const winMultiline = { getSelection: () => ({ toString: () => '  Line 1\nLine 2  ', anchorNode: null, focusNode: null }) };
  assert.deepStrictEqual(SelectionUtils.extractSelectionText(winMultiline, { activeElement: null }), {
    text: '  Line 1\nLine 2  ',
    blockedSensitive: false
  });
});

test('BarcodeEncoder encodes single-line ASCII, uses Code C for digits, and rejects multiline/Unicode/>64 chars', () => {
  const awb = BarcodeEncoder.encode('AWB-1234567890');
  assert.strictEqual(awb.format, 'CODE128');
  assert(awb.symbols.includes(99), 'Mixed AWB with 10 digits should switch to Code C');

  const pureDigits = BarcodeEncoder.encode('987654321012');
  assert.strictEqual(pureDigits.symbols[0], 105, 'Even numeric string should start in Code C');

  assert.throws(() => BarcodeEncoder.encode('Line1\nLine2'), (err) => err.code === 'MULTILINE');
  assert.throws(() => BarcodeEncoder.encode('नमस्ते'), (err) => err.code === 'NON_ASCII');
  assert.throws(() => BarcodeEncoder.encode('A'.repeat(65)), (err) => err.code === 'TOO_LONG');
});

console.log(`\nTotal passed: ${passed}`);
