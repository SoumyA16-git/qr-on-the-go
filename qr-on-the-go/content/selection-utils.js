/*
 * QR On The Go - DOM Selection & Sensitive Field Utilities
 * Works in browser content scripts and Node.js unit tests.
 */
(function (root) {
  'use strict';

  var SENSITIVE_AUTOCOMPLETE_TOKENS = {
    'current-password': true,
    'new-password': true,
    'one-time-code': true,
    'cc-number': true,
    'cc-csc': true,
    'cc-exp': true,
    'cc-exp-month': true,
    'cc-exp-year': true
  };

  // Explicit sensitive keywords matched on token boundaries (avoids false positives like tracking_id, awb_number, pincode)
  var SENSITIVE_KEYWORD_RE = /(?:^|[^a-z0-9])(password|passwd|pwd|passcode|otp|one[-_ ]?time[-_ ]?code|2fa|mfa|totp|pin|cvv|cvc|csc|ssn|credit[-_ ]?card|card[-_ ]?number|secret|api[-_ ]?key|auth[-_ ]?token)(?:$|[^a-z0-9])/i;

  function isCopyShortcut(event) {
    if (!event || event.repeat) return false;
    var keyIsC = event.code === 'KeyC' || (typeof event.key === 'string' && event.key.toLowerCase() === 'c');
    if (!keyIsC) return false;
    if (event.altKey || event.shiftKey) return false;
    // Ctrl+C (Windows/Linux) or Cmd+C (macOS), never both
    return Boolean(event.ctrlKey) !== Boolean(event.metaKey);
  }

  function hasSensitiveToken(value) {
    if (!value || typeof value !== 'string') return false;
    // Do not treat postal "pincode" as a PIN
    var cleaned = value.replace(/pin\s*code/gi, ' ');
    return SENSITIVE_KEYWORD_RE.test(cleaned);
  }

  function isSensitiveElement(el) {
    var current = el;
    var depth = 0;
    while (current && depth < 6) {
      if (current.nodeType === 1) {
        var tag = (current.tagName || '').toUpperCase();
        if (tag === 'INPUT') {
          var type = (current.getAttribute('type') || current.type || 'text').toLowerCase();
          if (type === 'password') return true;
        }

        var ac = (current.getAttribute && current.getAttribute('autocomplete')) || '';
        if (ac) {
          var tokens = ac.toLowerCase().trim().split(/\s+/);
          for (var i = 0; i < tokens.length; i++) {
            if (SENSITIVE_AUTOCOMPLETE_TOKENS[tokens[i]]) return true;
          }
        }

        if (tag === 'INPUT' || tag === 'TEXTAREA' || (current.isContentEditable)) {
          var attrs = [
            current.getAttribute && current.getAttribute('name'),
            current.getAttribute && current.getAttribute('id'),
            current.getAttribute && current.getAttribute('aria-label'),
            current.getAttribute && current.getAttribute('placeholder'),
            current.getAttribute && current.getAttribute('data-testid')
          ];
          for (var j = 0; j < attrs.length; j++) {
            if (hasSensitiveToken(attrs[j])) return true;
          }
        }
      }
      var rn = current.getRootNode ? current.getRootNode() : null;
      current = current.parentElement || (rn && rn.host) || null;
      depth++;
    }
    return false;
  }

  function getDeepActiveElement(doc) {
    var active = doc && doc.activeElement;
    while (active && active.shadowRoot && active.shadowRoot.activeElement) {
      active = active.shadowRoot.activeElement;
    }
    return active || null;
  }

  function extractFromInputElement(el) {
    if (!el || el.nodeType !== 1) return null;
    var tag = (el.tagName || '').toUpperCase();
    if (tag !== 'INPUT' && tag !== 'TEXTAREA') return null;

    if (isSensitiveElement(el)) {
      return { text: '', blockedSensitive: true };
    }

    if (tag === 'INPUT') {
      var type = (el.getAttribute('type') || el.type || 'text').toLowerCase();
      // Only text-like inputs reliably support selectionStart/selectionEnd
      var nonSelectable = {
        button: true, checkbox: true, color: true, date: true, 'datetime-local': true,
        file: true, hidden: true, image: true, month: true, radio: true,
        range: true, reset: true, submit: true, time: true, week: true
      };
      if (nonSelectable[type]) return null;
    }

    try {
      var start = el.selectionStart;
      var end = el.selectionEnd;
      if (typeof start === 'number' && typeof end === 'number' && end > start && typeof el.value === 'string') {
        return { text: el.value.slice(start, end), blockedSensitive: false };
      }
    } catch (err) {
      return null;
    }
    return null;
  }

  function extractFromShadowSelection(deepActive) {
    if (!deepActive || !deepActive.getRootNode) return '';
    var rootNode = deepActive.getRootNode();
    if (rootNode && typeof rootNode.getSelection === 'function') {
      try {
        var shadowSel = rootNode.getSelection();
        if (shadowSel && shadowSel.toString) {
          var s = shadowSel.toString();
          if (s) return s;
        }
      } catch (err) {
        // Ignore shadow selection errors
      }
    }
    return '';
  }

  function collectOpenShadowRoots(rootNode, out) {
    if (!rootNode || !rootNode.querySelectorAll) return;
    var all = rootNode.querySelectorAll('*');
    for (var i = 0; i < all.length && out.length < 32; i++) {
      if (all[i].shadowRoot) {
        out.push(all[i].shadowRoot);
        collectOpenShadowRoots(all[i].shadowRoot, out);
      }
    }
  }

  function extractSelectionText(win, doc) {
    var d = doc || (win && win.document);
    if (!d) return { text: '', blockedSensitive: false };

    // 1. Check active element (including inside open Shadow DOM) for input/textarea selection
    var deepActive = getDeepActiveElement(d);
    if (deepActive) {
      var inputRes = extractFromInputElement(deepActive);
      if (inputRes) {
        if (inputRes.blockedSensitive) return { text: '', blockedSensitive: true };
        if (inputRes.text && inputRes.text.trim().length > 0) {
          return { text: inputRes.text, blockedSensitive: false };
        }
      }
      if (deepActive.isContentEditable && isSensitiveElement(deepActive)) {
        return { text: '', blockedSensitive: true };
      }
    }

    // 2. Check shadowRoot.getSelection() on active shadow tree
    if (deepActive) {
      var shadowText = extractFromShadowSelection(deepActive);
      if (shadowText && shadowText.trim().length > 0) {
        if (isSensitiveElement(deepActive)) return { text: '', blockedSensitive: true };
        return { text: shadowText, blockedSensitive: false };
      }
    }

    // 3. Standard window.getSelection() (works for document & contenteditable)
    var sel = win && typeof win.getSelection === 'function' ? win.getSelection() : null;
    if (sel) {
      var text = sel.toString();
      if (text && text.trim().length > 0) {
        if (isSensitiveElement(sel.anchorNode) || isSensitiveElement(sel.focusNode)) {
          return { text: '', blockedSensitive: true };
        }
        return { text: text, blockedSensitive: false };
      }

      // Check composed selection across open Shadow DOMs if supported (Chrome 125+)
      if (typeof sel.getComposedRanges === 'function') {
        try {
          var shadowRoots = [];
          if (deepActive && deepActive.getRootNode) {
            var rn = deepActive.getRootNode();
            if (rn !== d) shadowRoots.push(rn);
          }
          if (shadowRoots.length === 0 && d.body) {
            collectOpenShadowRoots(d.body, shadowRoots);
          }
          if (shadowRoots.length > 0) {
            var ranges = sel.getComposedRanges.apply(sel, shadowRoots);
            if (ranges && ranges.length > 0) {
              var range = d.createRange();
              range.setStart(ranges[0].startContainer, ranges[0].startOffset);
              range.setEnd(ranges[0].endContainer, ranges[0].endOffset);
              var composedText = range.toString();
              if (composedText && composedText.trim().length > 0) {
                if (isSensitiveElement(ranges[0].startContainer) || isSensitiveElement(ranges[0].endContainer)) {
                  return { text: '', blockedSensitive: true };
                }
                return { text: composedText, blockedSensitive: false };
              }
            }
          }
        } catch (err) {
          // Ignore cross-root range fallback errors
        }
      }
    }

    return { text: '', blockedSensitive: false };
  }

  var api = {
    isCopyShortcut: isCopyShortcut,
    isSensitiveElement: isSensitiveElement,
    getDeepActiveElement: getDeepActiveElement,
    extractSelectionText: extractSelectionText
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.QROnTheGoSelectionUtils = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
