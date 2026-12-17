/*
 * QR On The Go - Manifest V3 Background Service Worker
 * Coordinates side panel opening, session state persistence, and keyboard shortcuts.
 */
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

var cachedSettings = Object.assign({}, DEFAULT_SETTINGS);
var openPanelPorts = new Set();
var openInFlight = false;
var lastOpenAttemptAt = 0;

function configurePanelBehavior() {
  if (chrome.sidePanel && typeof chrome.sidePanel.setPanelBehavior === 'function') {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(function () {
      // Ignore on unsupported older Chrome builds
    });
  }
}

function loadSettingsCache() {
  chrome.storage.local.get([STORAGE_KEY_SETTINGS], function (data) {
    if (chrome.runtime.lastError) return;
    if (data && data[STORAGE_KEY_SETTINGS]) {
      cachedSettings = Object.assign({}, DEFAULT_SETTINGS, data[STORAGE_KEY_SETTINGS]);
    }
  });
}

function setPendingBadge(pending) {
  if (!chrome.action) return;
  if (pending) {
    chrome.action.setBadgeBackgroundColor({ color: '#18181B' }, function () {
      void chrome.runtime.lastError;
    });
    if (typeof chrome.action.setBadgeTextColor === 'function') {
      chrome.action.setBadgeTextColor({ color: '#FFFFFF' }, function () {
        void chrome.runtime.lastError;
      });
    }
    chrome.action.setBadgeText({ text: 'QR' }, function () {
      void chrome.runtime.lastError;
    });
  } else {
    chrome.action.setBadgeText({ text: '' }, function () {
      void chrome.runtime.lastError;
    });
  }
}

var sessionWriteQueue = Promise.resolve();

function saveSessionState(patch) {
  sessionWriteQueue = sessionWriteQueue.then(function () {
    return new Promise(function (resolve) {
      chrome.storage.session.get([SESSION_KEY_STATE], function (data) {
        if (chrome.runtime.lastError) {
          resolve();
          return;
        }
        var prev = (data && data[SESSION_KEY_STATE]) || {};
        var next = Object.assign({}, prev, patch);
        var update = {};
        update[SESSION_KEY_STATE] = next;
        chrome.storage.session.set(update, function () {
          void chrome.runtime.lastError;
          resolve();
        });
      });
    });
  });
}

function broadcastToPanels(payload) {
  openPanelPorts.forEach(function (port) {
    try {
      port.postMessage(payload);
    } catch (err) {
      openPanelPorts.delete(port);
    }
  });
}

function injectIntoExistingTabs() {
  if (!chrome.tabs || !chrome.scripting) return;
  chrome.tabs.query({}, function (tabs) {
    if (chrome.runtime.lastError || !tabs) return;
    for (var i = 0; i < tabs.length; i++) {
      var tab = tabs[i];
      if (!tab || typeof tab.id !== 'number') continue;
      if (tab.url && !/^(https?|file):/i.test(tab.url)) continue;
      if (!tab.url) continue;
      chrome.scripting
        .executeScript({
          target: { tabId: tab.id, allFrames: true },
          files: ['content/selection-utils.js', 'content/content-script.js']
        })
        .catch(function () {
          // Ignore tabs where script injection is restricted
        });
    }
  });
}

configurePanelBehavior();
loadSettingsCache();

chrome.runtime.onInstalled.addListener(function () {
  configurePanelBehavior();
  injectIntoExistingTabs();
  chrome.storage.local.get([STORAGE_KEY_SETTINGS, STORAGE_KEY_HOSTS], function (data) {
    if (chrome.runtime.lastError) return;
    var toSet = {};
    if (!data || !data[STORAGE_KEY_SETTINGS]) {
      toSet[STORAGE_KEY_SETTINGS] = Object.assign({}, DEFAULT_SETTINGS);
    }
    if (!data || !data[STORAGE_KEY_HOSTS]) {
      toSet[STORAGE_KEY_HOSTS] = {};
    }
    if (Object.keys(toSet).length > 0) {
      chrome.storage.local.set(toSet);
    }
  });
});

chrome.runtime.onStartup.addListener(function () {
  configurePanelBehavior();
  loadSettingsCache();
  setPendingBadge(false);
});

chrome.storage.onChanged.addListener(function (changes, areaName) {
  if (areaName === 'local' && changes[STORAGE_KEY_SETTINGS]) {
    cachedSettings = Object.assign({}, DEFAULT_SETTINGS, changes[STORAGE_KEY_SETTINGS].newValue || {});
  }
});

chrome.runtime.onConnect.addListener(function (port) {
  if (port.name !== 'qr-sidepanel') return;
  openPanelPorts.add(port);
  setPendingBadge(false);
  port.onDisconnect.addListener(function () {
    openPanelPorts.delete(port);
  });
});

chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
  if (!message || !message.type) return false;

  if (message.type === 'QR_CAPTURED_TEXT') {
    var text = typeof message.text === 'string' ? message.text : '';
    if (!text || text.trim().length === 0) {
      sendResponse({ ok: false, reason: 'empty' });
      return false;
    }

    var shouldAutoOpen =
      typeof message.autoOpen === 'boolean' ? message.autoOpen : cachedSettings.autoOpen;
    var windowId = sender && sender.tab && typeof sender.tab.windowId === 'number' ? sender.tab.windowId : null;
    var panelAlreadyOpen = openPanelPorts.size > 0;
    var now = Date.now();

    // Attempt chrome.sidePanel.open() synchronously before unrelated async work to preserve user gesture
    if (!panelAlreadyOpen && shouldAutoOpen && windowId !== null && chrome.sidePanel && typeof chrome.sidePanel.open === 'function') {
      if (!openInFlight && now - lastOpenAttemptAt > 200) {
        openInFlight = true;
        lastOpenAttemptAt = now;
        chrome.sidePanel
          .open({ windowId: windowId })
          .then(function () {
            openInFlight = false;
            setPendingBadge(false);
            saveSessionState({ autoOpenUnavailable: false });
          })
          .catch(function () {
            openInFlight = false;
            if (openPanelPorts.size === 0) {
              setPendingBadge(true);
            }
            saveSessionState({ autoOpenUnavailable: true });
          });
      }
    } else if (panelAlreadyOpen) {
      setPendingBadge(false);
    }

    var updatedAt = now;
    saveSessionState({
      currentText: text,
      updatedAt: updatedAt,
      sourceHost: message.sourceHost || ''
    });

    if (panelAlreadyOpen) {
      broadcastToPanels({
        type: 'QR_UPDATE',
        text: text,
        updatedAt: updatedAt
      });
    }

    sendResponse({ ok: true });
    return false;
  }

  if (message.type === 'QR_CLEAR_PENDING_NOTICE') {
    setPendingBadge(false);
    saveSessionState({ autoOpenUnavailable: false });
    sendResponse({ ok: true });
    return false;
  }

  return false;
});

if (chrome.commands && chrome.commands.onCommand) {
  chrome.commands.onCommand.addListener(function (command, tab) {
    if (command !== 'open-side-panel') return;
    if (!chrome.sidePanel || typeof chrome.sidePanel.open !== 'function') return;

    if (tab && typeof tab.windowId === 'number') {
      chrome.sidePanel
        .open({ windowId: tab.windowId })
        .then(function () {
          setPendingBadge(false);
          saveSessionState({ autoOpenUnavailable: false });
        })
        .catch(function () {
          // Ignore if current window cannot host side panel
        });
      return;
    }

    chrome.windows.getLastFocused({ populate: false }, function (win) {
      if (chrome.runtime.lastError || !win || typeof win.id !== 'number') return;
      chrome.sidePanel
        .open({ windowId: win.id })
        .then(function () {
          setPendingBadge(false);
          saveSessionState({ autoOpenUnavailable: false });
        })
        .catch(function () {});
    });
  });
}
