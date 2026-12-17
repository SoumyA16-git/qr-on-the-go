/*
 * QR On The Go - Side Panel Application
 * Handles live QR rendering, manual editing, PNG export, clipboard actions, and settings.
 */
(function () {
  'use strict';

  var STORAGE_KEY_SETTINGS = 'qrSettings';
  var STORAGE_KEY_HOSTS = 'enabledSelectionHosts';
  var SESSION_KEY_STATE = 'qrSessionState';

  var DEFAULT_SETTINGS = {
    autoGenerate: true,
    autoOpen: true,
    theme: 'system',
    ecc: 'M'
  };

  var settings = Object.assign({}, DEFAULT_SETTINGS);
  var enabledHosts = {};
  var activeSiteHost = '';
  var currentText = '';
  var currentQr = null;
  var currentBarcode = null;
  var debounceTimer = null;
  var feedbackTimer = null;
  var lastRemoteUpdatedAt = 0;
  var lastLocalSavedText = null;
  var port = null;

  // DOM references
  var settingsToggleBtn = document.getElementById('settings-toggle');
  var settingsPanel = document.getElementById('settings-panel');
  var settingAutoGenerate = document.getElementById('setting-auto-generate');
  var settingAutoOpen = document.getElementById('setting-auto-open');
  var settingSiteSelection = document.getElementById('setting-site-selection');
  var siteHostHint = document.getElementById('site-host-hint');
  var resetSettingsBtn = document.getElementById('reset-settings');
  var themeButtons = Array.prototype.slice.call(document.querySelectorAll('[data-theme]'));
  var eccButtons = Array.prototype.slice.call(document.querySelectorAll('[data-ecc]'));

  var qrInput = document.getElementById('qr-input');
  var charCountEl = document.getElementById('char-count');
  var clearBtn = document.getElementById('clear-btn');
  var qrFrame = document.getElementById('qr-frame');
  var qrCanvas = document.getElementById('qr-canvas');
  var emptyStateEl = document.getElementById('empty-state');
  var errorStateEl = document.getElementById('error-state');

  var barcodeSection = document.getElementById('barcode-section');
  var barcodeFrame = document.getElementById('barcode-frame');
  var barcodeCanvas = document.getElementById('barcode-canvas');
  var barcodeNoteEl = document.getElementById('barcode-note');
  var downloadBarcodeBtn = document.getElementById('download-barcode-btn');
  var copyBarcodeBtn = document.getElementById('copy-barcode-btn');

  var downloadBtn = document.getElementById('download-btn');
  var copyImageBtn = document.getElementById('copy-image-btn');
  var copyTextBtn = document.getElementById('copy-text-btn');
  var feedbackBar = document.getElementById('feedback-bar');
  var footerAutoGenerate = document.getElementById('footer-auto-generate');
  var shortcutHint = document.getElementById('shortcut-hint');

  function isMacOS() {
    var platform = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
    return /mac/i.test(platform);
  }

  function showFeedback(message, isError) {
    if (feedbackTimer) {
      clearTimeout(feedbackTimer);
      feedbackTimer = null;
    }
    feedbackBar.textContent = message || '';
    feedbackBar.classList.toggle('is-error', Boolean(isError));
    if (message) {
      feedbackTimer = setTimeout(function () {
        feedbackBar.textContent = '';
        feedbackBar.classList.remove('is-error');
      }, 2800);
    }
  }

  function applyTheme(theme) {
    var valid = theme === 'light' || theme === 'dark' || theme === 'system' ? theme : 'system';
    document.documentElement.setAttribute('data-theme', valid);
    themeButtons.forEach(function (btn) {
      btn.classList.toggle('is-active', btn.getAttribute('data-theme') === valid);
    });
  }

  function applySettingsToUI() {
    settingAutoGenerate.checked = settings.autoGenerate !== false;
    footerAutoGenerate.checked = settings.autoGenerate !== false;
    settingAutoOpen.checked = settings.autoOpen !== false;
    applyTheme(settings.theme);

    var ecc = settings.ecc || 'M';
    eccButtons.forEach(function (btn) {
      btn.classList.toggle('is-active', btn.getAttribute('data-ecc') === ecc);
    });
  }

  function saveSettings(patch) {
    settings = Object.assign({}, settings, patch);
    applySettingsToUI();
    var payload = {};
    payload[STORAGE_KEY_SETTINGS] = settings;
    chrome.storage.local.set(payload);
  }

  function updateCharCount(text) {
    var len = text.length;
    charCountEl.textContent = len === 1 ? '1 char' : len + ' chars';
  }

  function updateActionButtons() {
    var hasText = currentText.length > 0;
    var hasValidQr = Boolean(currentQr);
    var hasValidBarcode = Boolean(currentBarcode);
    clearBtn.disabled = !hasText;
    copyTextBtn.disabled = !hasText;
    downloadBtn.disabled = !hasValidQr;
    copyImageBtn.disabled = !hasValidQr;
    downloadBarcodeBtn.disabled = !hasValidBarcode;
    copyBarcodeBtn.disabled = !hasValidBarcode;
  }

  function renderBarcode(text) {
    if (!text || text.trim().length === 0 || !window.BarcodeEncoder) {
      currentBarcode = null;
      barcodeSection.hidden = true;
      barcodeCanvas.hidden = true;
      barcodeNoteEl.hidden = true;
      barcodeFrame.classList.remove('has-barcode');
      return;
    }

    barcodeSection.hidden = false;
    try {
      var bc = window.BarcodeEncoder.encode(text);
      currentBarcode = bc;
      window.BarcodeEncoder.renderToCanvas(barcodeCanvas, bc, {
        widthPx: 600,
        heightPx: 120,
        quietModules: 10,
        padY: 12
      });
      barcodeNoteEl.hidden = true;
      barcodeCanvas.hidden = false;
      barcodeFrame.classList.add('has-barcode');
    } catch (err) {
      currentBarcode = null;
      barcodeCanvas.hidden = true;
      barcodeNoteEl.textContent = 'Barcode supports single-line ASCII up to 64 chars.';
      barcodeNoteEl.hidden = false;
      barcodeFrame.classList.remove('has-barcode');
    }
  }

  function renderQr(text) {
    currentText = text;
    updateCharCount(text);

    if (!text || text.trim().length === 0) {
      currentQr = null;
      qrCanvas.hidden = true;
      errorStateEl.hidden = true;
      emptyStateEl.hidden = false;
      qrFrame.classList.remove('has-qr');
      renderBarcode('');
      updateActionButtons();
      return;
    }

    try {
      var qr = window.QREncoder.encode(text, settings.ecc || 'M');
      currentQr = qr;
      window.QREncoder.renderToCanvas(qrCanvas, qr, {
        sizePx: 512,
        quietModules: 4
      });
      emptyStateEl.hidden = true;
      errorStateEl.hidden = true;
      qrCanvas.hidden = false;
      qrFrame.classList.add('has-qr');
    } catch (err) {
      currentQr = null;
      qrCanvas.hidden = true;
      emptyStateEl.hidden = true;
      errorStateEl.textContent = 'Content exceeds QR capacity.';
      errorStateEl.hidden = false;
      qrFrame.classList.remove('has-qr');
      showFeedback('Content exceeds QR capacity.', true);
    }

    renderBarcode(text);
    updateActionButtons();
  }

  function saveSessionText(text) {
    lastLocalSavedText = text;
    chrome.storage.session.get([SESSION_KEY_STATE], function (data) {
      if (chrome.runtime.lastError) return;
      var prev = (data && data[SESSION_KEY_STATE]) || {};
      var next = Object.assign({}, prev, {
        currentText: text,
        updatedAt: Date.now(),
        autoOpenUnavailable: false
      });
      var payload = {};
      payload[SESSION_KEY_STATE] = next;
      chrome.storage.session.set(payload);
    });
  }

  function applyIncomingText(text, updatedAt) {
    if (typeof updatedAt === 'number' && updatedAt > 0) {
      if (updatedAt <= lastRemoteUpdatedAt) return;
      lastRemoteUpdatedAt = updatedAt;
    }
    if (qrInput.value !== text) {
      qrInput.value = text;
    }
    renderQr(text);
  }

  function createExportPngBlob(callback) {
    if (!currentQr) {
      callback(new Error('NO_QR'));
      return;
    }
    var exportCanvas = document.createElement('canvas');
    window.QREncoder.renderToCanvas(exportCanvas, currentQr, {
      sizePx: 1024,
      quietModules: 4
    });
    exportCanvas.toBlob(function (blob) {
      if (!blob) {
        callback(new Error('PNG_ENCODE_FAILED'));
        return;
      }
      callback(null, blob);
    }, 'image/png');
  }

  function createExportBarcodeBlob(callback) {
    if (!currentBarcode || !window.BarcodeEncoder) {
      callback(new Error('NO_BARCODE'));
      return;
    }
    var exportCanvas = document.createElement('canvas');
    window.BarcodeEncoder.renderToCanvas(exportCanvas, currentBarcode, {
      widthPx: 1024,
      heightPx: 320,
      quietModules: 10,
      padY: 36
    });
    exportCanvas.toBlob(function (blob) {
      if (!blob) {
        callback(new Error('PNG_ENCODE_FAILED'));
        return;
      }
      callback(null, blob);
    }, 'image/png');
  }

  function refreshActiveSiteStatus() {
    if (!chrome.tabs || !chrome.tabs.query) return;
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      if (chrome.runtime.lastError || !tabs || !tabs[0] || typeof tabs[0].id !== 'number') {
        setSiteToggleUnavailable();
        return;
      }
      var tabId = tabs[0].id;
      try {
        chrome.tabs.sendMessage(tabId, { type: 'QR_GET_SITE_INFO' }, function (info) {
          if (chrome.runtime.lastError || !info || !info.hostname) {
            setSiteToggleUnavailable();
            return;
          }
          var proto = info.protocol || '';
          if (proto !== 'http:' && proto !== 'https:' && proto !== 'file:') {
            setSiteToggleUnavailable();
            return;
          }
          activeSiteHost = info.hostname;
          siteHostHint.textContent = info.hostname;
          settingSiteSelection.disabled = false;
          settingSiteSelection.checked = Boolean(enabledHosts[activeSiteHost]);
        });
      } catch (err) {
        setSiteToggleUnavailable();
      }
    });
  }

  function setSiteToggleUnavailable() {
    activeSiteHost = '';
    siteHostHint.textContent = 'Unavailable on this page';
    settingSiteSelection.checked = false;
    settingSiteSelection.disabled = true;
  }

  function connectBackgroundPort() {
    try {
      port = chrome.runtime.connect({ name: 'qr-sidepanel' });
      port.onMessage.addListener(function (message) {
        if (message && message.type === 'QR_UPDATE' && typeof message.text === 'string') {
          applyIncomingText(message.text, message.updatedAt);
        }
      });
      port.onDisconnect.addListener(function () {
        port = null;
      });
    } catch (err) {
      port = null;
    }
  }

  // Event bindings
  qrInput.addEventListener('input', function () {
    var val = qrInput.value;
    updateCharCount(val);
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(function () {
      renderQr(val);
      saveSessionText(val);
    }, 100);
  });

  clearBtn.addEventListener('click', function () {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    qrInput.value = '';
    renderQr('');
    saveSessionText('');
    showFeedback('');
    qrInput.focus();
  });

  downloadBtn.addEventListener('click', function () {
    createExportPngBlob(function (err, blob) {
      if (err || !blob) {
        showFeedback('Unable to export PNG.', true);
        return;
      }
      var url = URL.createObjectURL(blob);
      var link = document.createElement('a');
      link.href = url;
      link.download = 'qr-on-the-go.png';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(function () {
        URL.revokeObjectURL(url);
      }, 1000);
      showFeedback('QR downloaded.');
    });
  });

  copyImageBtn.addEventListener('click', function () {
    createExportPngBlob(function (err, blob) {
      if (err || !blob) {
        showFeedback('Unable to copy QR image.', true);
        return;
      }
      if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
        showFeedback('Clipboard image copy unavailable.', true);
        return;
      }
      navigator.clipboard
        .write([new ClipboardItem({ 'image/png': blob })])
        .then(function () {
          showFeedback('QR image copied.');
        })
        .catch(function () {
          showFeedback('Unable to copy QR image.', true);
        });
    });
  });

  copyTextBtn.addEventListener('click', function () {
    if (!currentText) return;
    if (!navigator.clipboard || !navigator.clipboard.writeText) {
      showFeedback('Clipboard unavailable.', true);
      return;
    }
    navigator.clipboard
      .writeText(currentText)
      .then(function () {
        showFeedback('Text copied.');
      })
      .catch(function () {
        showFeedback('Unable to copy text.', true);
      });
  });

  downloadBarcodeBtn.addEventListener('click', function () {
    createExportBarcodeBlob(function (err, blob) {
      if (err || !blob) {
        showFeedback('Unable to export barcode PNG.', true);
        return;
      }
      var url = URL.createObjectURL(blob);
      var link = document.createElement('a');
      link.href = url;
      link.download = 'barcode-on-the-go.png';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(function () {
        URL.revokeObjectURL(url);
      }, 1000);
      showFeedback('Barcode downloaded.');
    });
  });

  copyBarcodeBtn.addEventListener('click', function () {
    createExportBarcodeBlob(function (err, blob) {
      if (err || !blob) {
        showFeedback('Unable to copy barcode image.', true);
        return;
      }
      if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
        showFeedback('Clipboard image copy unavailable.', true);
        return;
      }
      navigator.clipboard
        .write([new ClipboardItem({ 'image/png': blob })])
        .then(function () {
          showFeedback('Barcode copied.');
        })
        .catch(function () {
          showFeedback('Unable to copy barcode image.', true);
        });
    });
  });

  settingsToggleBtn.addEventListener('click', function () {
    var opening = settingsPanel.hidden;
    settingsPanel.hidden = !opening;
    settingsToggleBtn.setAttribute('aria-expanded', opening ? 'true' : 'false');
    if (opening) {
      refreshActiveSiteStatus();
    }
  });

  settingAutoGenerate.addEventListener('change', function () {
    saveSettings({ autoGenerate: settingAutoGenerate.checked });
  });

  footerAutoGenerate.addEventListener('change', function () {
    saveSettings({ autoGenerate: footerAutoGenerate.checked });
  });

  settingAutoOpen.addEventListener('change', function () {
    saveSettings({ autoOpen: settingAutoOpen.checked });
  });

  settingSiteSelection.addEventListener('change', function () {
    if (!activeSiteHost) return;
    var enabled = settingSiteSelection.checked;
    var nextHosts = Object.assign({}, enabledHosts);
    if (enabled) {
      nextHosts[activeSiteHost] = true;
    } else {
      delete nextHosts[activeSiteHost];
    }
    enabledHosts = nextHosts;
    var payload = {};
    payload[STORAGE_KEY_HOSTS] = enabledHosts;
    chrome.storage.local.set(payload);

    if (chrome.tabs && chrome.tabs.query) {
      chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
        if (chrome.runtime.lastError || !tabs || !tabs[0]) return;
        chrome.tabs.sendMessage(
          tabs[0].id,
          { type: 'QR_SET_SITE_SELECTION', hostname: activeSiteHost, enabled: enabled },
          function () {
            void chrome.runtime.lastError;
          }
        );
      });
    }
  });

  themeButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      saveSettings({ theme: btn.getAttribute('data-theme') });
    });
  });

  eccButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      saveSettings({ ecc: btn.getAttribute('data-ecc') });
      renderQr(qrInput.value);
    });
  });

  resetSettingsBtn.addEventListener('click', function () {
    settings = Object.assign({}, DEFAULT_SETTINGS);
    enabledHosts = {};
    applySettingsToUI();
    var payload = {};
    payload[STORAGE_KEY_SETTINGS] = settings;
    payload[STORAGE_KEY_HOSTS] = {};
    chrome.storage.local.set(payload);
    refreshActiveSiteStatus();
    renderQr(qrInput.value);
    showFeedback('Settings reset.');
  });

  if (chrome.tabs && chrome.tabs.onActivated) {
    chrome.tabs.onActivated.addListener(function () {
      if (!settingsPanel.hidden) {
        refreshActiveSiteStatus();
      }
    });
  }

  // Keep synced even if service worker restarted and closed the port
  chrome.storage.onChanged.addListener(function (changes, areaName) {
    if (areaName === 'local') {
      if (changes[STORAGE_KEY_SETTINGS] && changes[STORAGE_KEY_SETTINGS].newValue) {
        settings = Object.assign({}, DEFAULT_SETTINGS, changes[STORAGE_KEY_SETTINGS].newValue);
        applySettingsToUI();
        renderQr(qrInput.value);
      }
      if (changes[STORAGE_KEY_HOSTS]) {
        enabledHosts = changes[STORAGE_KEY_HOSTS].newValue || {};
        if (!settingsPanel.hidden && activeSiteHost) {
          settingSiteSelection.checked = Boolean(enabledHosts[activeSiteHost]);
        }
      }
    }

    if (areaName === 'session' && changes[SESSION_KEY_STATE]) {
      var state = changes[SESSION_KEY_STATE].newValue;
      if (state && typeof state.currentText === 'string') {
        if (state.currentText === lastLocalSavedText) {
          lastLocalSavedText = null;
          return;
        }
        applyIncomingText(state.currentText, state.updatedAt);
        if (!port) {
          connectBackgroundPort();
        }
      }
    }
  });

  // Initial startup
  if (isMacOS()) {
    var autoGenLabel = document.querySelector('label[for="setting-auto-generate"]');
    var footerLabel = document.querySelector('.footer-toggle span');
    if (autoGenLabel) autoGenLabel.textContent = 'Auto-generate on Cmd+C';
    if (footerLabel) footerLabel.textContent = 'Auto-generate on Cmd+C';
    qrInput.placeholder = 'Select text on a page and press Cmd+C, or enter text here';
    shortcutHint.textContent = 'Alt+Q';
  }

  connectBackgroundPort();

  chrome.storage.local.get([STORAGE_KEY_SETTINGS, STORAGE_KEY_HOSTS], function (data) {
    if (!chrome.runtime.lastError && data) {
      if (data[STORAGE_KEY_SETTINGS]) {
        settings = Object.assign({}, DEFAULT_SETTINGS, data[STORAGE_KEY_SETTINGS]);
      }
      if (data[STORAGE_KEY_HOSTS]) {
        enabledHosts = data[STORAGE_KEY_HOSTS];
      }
    }
    applySettingsToUI();

    chrome.storage.session.get([SESSION_KEY_STATE], function (sessionData) {
      var state = (!chrome.runtime.lastError && sessionData && sessionData[SESSION_KEY_STATE]) || {};
      if (typeof state.currentText === 'string' && state.currentText.length > 0) {
        applyIncomingText(state.currentText, state.updatedAt || 0);
      } else {
        renderQr('');
      }
      if (state.autoOpenUnavailable) {
        showFeedback('Automatic opening unavailable.', false);
        chrome.runtime.sendMessage({ type: 'QR_CLEAR_PENDING_NOTICE' }, function () {
          void chrome.runtime.lastError;
        });
      }
    });
  });
})();
