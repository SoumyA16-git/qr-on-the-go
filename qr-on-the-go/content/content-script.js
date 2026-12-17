/*
 * QR On The Go - Content Script
 * Runs at document_start in an isolated world to capture selected text on Ctrl+C / Cmd+C
 * before website copy handlers can interfere, without modifying clipboard behavior.
 */
(function () {
  'use strict';

  if (window.__qrOnTheGoContentLoaded) return;
  window.__qrOnTheGoContentLoaded = true;

  var utils = globalThis.QROnTheGoSelectionUtils;
  if (!utils) return;

  var STYLE_ID = 'qr-on-the-go-enable-selection';
  var STORAGE_KEY_SETTINGS = 'qrSettings';
  var STORAGE_KEY_HOSTS = 'enabledSelectionHosts';

  var cachedSettings = {
    autoGenerate: true,
    autoOpen: true
  };
  var siteSelectionEnabled = false;
  var lastSentText = '';
  var lastSentAt = 0;

  function getHostname() {
    try {
      return (window.location && window.location.hostname) || '';
    } catch (err) {
      return '';
    }
  }

  function applySelectionStyle(enabled) {
    siteSelectionEnabled = Boolean(enabled);
    var existing = document.getElementById(STYLE_ID);

    if (!siteSelectionEnabled) {
      if (existing && existing.parentNode) {
        existing.parentNode.removeChild(existing);
      }
      return;
    }

    if (existing) return;

    var inject = function () {
      if (!siteSelectionEnabled || document.getElementById(STYLE_ID)) return;
      var target = document.head || document.documentElement;
      if (!target) return;
      var style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent =
        '*, *::before, *::after { -webkit-user-select: text !important; user-select: text !important; }';
      target.appendChild(style);
    };

    if (document.head || document.documentElement) {
      inject();
    } else {
      document.addEventListener('DOMContentLoaded', inject, { once: true });
    }
  }

  function syncFromStorage() {
    if (!chrome.storage || !chrome.storage.local) return;
    try {
      chrome.storage.local.get([STORAGE_KEY_SETTINGS, STORAGE_KEY_HOSTS], function (data) {
        if (chrome.runtime && chrome.runtime.lastError) return;
        if (data && data[STORAGE_KEY_SETTINGS]) {
          var s = data[STORAGE_KEY_SETTINGS];
          cachedSettings.autoGenerate = s.autoGenerate !== false;
          cachedSettings.autoOpen = s.autoOpen !== false;
        }
        var host = getHostname();
        var hosts = (data && data[STORAGE_KEY_HOSTS]) || {};
        applySelectionStyle(Boolean(host && hosts[host]));
      });
    } catch (err) {
      // Extension context may be invalidated after reload
    }
  }

  syncFromStorage();

  if (chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener(function (changes, areaName) {
      if (areaName !== 'local') return;
      if (changes[STORAGE_KEY_SETTINGS] && changes[STORAGE_KEY_SETTINGS].newValue) {
        var s = changes[STORAGE_KEY_SETTINGS].newValue;
        cachedSettings.autoGenerate = s.autoGenerate !== false;
        cachedSettings.autoOpen = s.autoOpen !== false;
      }
      if (changes[STORAGE_KEY_HOSTS]) {
        var host = getHostname();
        var hosts = changes[STORAGE_KEY_HOSTS].newValue || {};
        applySelectionStyle(Boolean(host && hosts[host]));
      }
    });
  }

  // Only bypass site selectstart blocks when user explicitly enabled selection on this site
  window.addEventListener(
    'selectstart',
    function (event) {
      if (siteSelectionEnabled) {
        event.stopPropagation();
      }
    },
    true
  );

  function captureAndSend() {
    if (!cachedSettings.autoGenerate) return;

    var result = utils.extractSelectionText(window, document);
    if (result.blockedSensitive || !result.text) return;

    var now = Date.now();
    if (result.text === lastSentText && now - lastSentAt < 250) {
      return;
    }
    lastSentText = result.text;
    lastSentAt = now;

    try {
      chrome.runtime.sendMessage(
        {
          type: 'QR_CAPTURED_TEXT',
          text: result.text,
          autoOpen: cachedSettings.autoOpen,
          sourceHost: getHostname()
        },
        function () {
          // Read lastError to avoid unchecked runtime errors when worker is restarting
          void chrome.runtime.lastError;
        }
      );
    } catch (err) {
      // Ignore invalidated extension context
    }
  }

  // Capture-phase passive listener: captures DOM selection before page scripts run, never blocks native copy
  window.addEventListener(
    'keydown',
    function (event) {
      if (!cachedSettings.autoGenerate) return;
      if (!utils.isCopyShortcut(event)) return;
      captureAndSend();
    },
    { capture: true, passive: true }
  );

  // Also capture on copy event (e.g. context-menu Copy), deduplicated with keydown above
  window.addEventListener(
    'copy',
    function () {
      captureAndSend();
    },
    { capture: true, passive: true }
  );

  if (chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
      if (!message || !message.type) return;
      if (message.type === 'QR_GET_SITE_INFO') {
        if (window === window.top) {
          sendResponse({
            hostname: getHostname(),
            protocol: window.location ? window.location.protocol : '',
            selectionEnabled: siteSelectionEnabled
          });
        }
        return false;
      }
      if (message.type === 'QR_SET_SITE_SELECTION') {
        if (message.hostname && message.hostname === getHostname()) {
          applySelectionStyle(Boolean(message.enabled));
        }
        return false;
      }
    });
  }
})();
