const DEFAULT_GROK_TTS_URL = "https://console.x.ai/voice/text-to-speech";
const LAST_GROK_TTS_URL_KEY = "lastGrokTtsUrl";

const DEFAULT_SETTINGS = {
  enabled: true,
  sendOnCopyClick: true,
  autoReadOnTyping: false,
  autoReadDelayMs: 250,
  autoPlayFallback: true
};

let requestCounter = 0;

async function getSettings() {
  const stored = await chrome.storage.sync.get(DEFAULT_SETTINGS);
  return { ...DEFAULT_SETTINGS, ...stored };
}

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.sync.get(null);
  const toSet = {};
  for (const [key, val] of Object.entries(DEFAULT_SETTINGS)) {
    if (!(key in existing)) {
      toSet[key] = val;
    }
  }
  if (Object.keys(toSet).length > 0) {
    await chrome.storage.sync.set(toSet);
  }
});

async function findGrokTtsTab() {
  const exactTabs = await chrome.tabs.query({
    url: [
      "https://console.x.ai/*/voice/text-to-speech*",
      "https://console.x.ai/voice/text-to-speech*"
    ]
  });
  if (exactTabs.length > 0) {
    // Prefer an active non-discarded tab if multiple exist, else first non-discarded tab
    const preferred =
      exactTabs.find((t) => !t.discarded && t.active) ||
      exactTabs.find((t) => !t.discarded) ||
      exactTabs[0];

    if (preferred && preferred.url && preferred.url.includes("/voice/text-to-speech")) {
      chrome.storage.local.set({ [LAST_GROK_TTS_URL_KEY]: preferred.url }).catch(() => {});
    }
    return preferred;
  }
  return null;
}

async function getPreferredGrokTtsUrl() {
  try {
    const data = await chrome.storage.local.get(LAST_GROK_TTS_URL_KEY);
    const saved = data && data[LAST_GROK_TTS_URL_KEY];
    if (typeof saved === "string" && saved.startsWith("https://console.x.ai/")) {
      return saved;
    }
  } catch (_) {}
  return DEFAULT_GROK_TTS_URL;
}

async function sendToTabWithAutoInject(tabId, scriptFile, payload) {
  try {
    return await chrome.tabs.sendMessage(tabId, payload);
  } catch (err) {
    const msg = String(err && err.message ? err.message : err);
    if (
      msg.includes("Receiving end does not exist") ||
      msg.includes("Could not establish connection")
    ) {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: [scriptFile]
      });
      await new Promise((r) => setTimeout(r, 120));
      return await chrome.tabs.sendMessage(tabId, payload);
    }
    throw err;
  }
}

async function handleSpeakText(text) {
  const settings = await getSettings();
  if (!settings.enabled) {
    return { ok: false, code: "DISABLED", message: "Extension đang tạm tắt" };
  }

  const trimmed = (text || "").trim();
  if (!trimmed) {
    return { ok: false, code: "EMPTY_TEXT", message: "Không có nội dung để đọc" };
  }

  const ttsTab = await findGrokTtsTab();
  if (!ttsTab || !ttsTab.id) {
    return {
      ok: false,
      code: "NO_TTS_TAB",
      message: "Chưa mở tab Grok Text-to-Speech (console.x.ai/.../voice/text-to-speech)"
    };
  }

  if (ttsTab.discarded) {
    return {
      ok: false,
      code: "TAB_DISCARDED",
      message:
        "Tab Grok TTS đang bị Chrome tạm dừng (Memory Saver). Hãy click mở lại tab đó 1 lần."
    };
  }

  const requestId = ++requestCounter;
  try {
    const response = await sendToTabWithAutoInject(ttsTab.id, "content-grok.js", {
      type: "GROK_SPEAK",
      text: trimmed,
      autoPlayFallback: settings.autoPlayFallback,
      requestId
    });
    return response || { ok: true, message: "Đã gửi sang Grok TTS" };
  } catch (err) {
    return {
      ok: false,
      code: "SEND_FAILED",
      message: `Không gửi được sang Grok TTS: ${err && err.message ? err.message : err}`
    };
  }
}

async function handleReplayAudio() {
  const settings = await getSettings();
  if (!settings.enabled) {
    return { ok: false, code: "DISABLED", message: "Extension đang tạm tắt" };
  }

  const ttsTab = await findGrokTtsTab();
  if (!ttsTab || !ttsTab.id) {
    return {
      ok: false,
      code: "NO_TTS_TAB",
      message: "Chưa mở tab Grok Text-to-Speech (console.x.ai/.../voice/text-to-speech)"
    };
  }

  if (ttsTab.discarded) {
    return {
      ok: false,
      code: "TAB_DISCARDED",
      message: "Tab Grok TTS đang bị tạm dừng. Hãy click lại vào tab đó."
    };
  }

  try {
    const response = await sendToTabWithAutoInject(ttsTab.id, "content-grok.js", {
      type: "GROK_REPLAY"
    });
    return response || { ok: true, message: "Đang phát lại" };
  } catch (err) {
    return {
      ok: false,
      code: "REPLAY_FAILED",
      message: `Không phát lại được: ${err && err.message ? err.message : err}`
    };
  }
}

async function handleOpenTtsTab(activate = true) {
  const existing = await findGrokTtsTab();
  if (existing && existing.id) {
    if (activate) {
      await chrome.tabs.update(existing.id, { active: true });
      if (existing.windowId != null) {
        await chrome.windows.update(existing.windowId, { focused: true });
      }
    }
    return { ok: true, tabId: existing.id, alreadyOpen: true };
  }
  const targetUrl = await getPreferredGrokTtsUrl();
  const created = await chrome.tabs.create({ url: targetUrl, active: activate });
  return { ok: true, tabId: created.id, alreadyOpen: false };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) return;

  (async () => {
    switch (message.type) {
      case "SPEAK_TEXT":
        sendResponse(await handleSpeakText(message.text));
        break;

      case "REPLAY_AUDIO":
        sendResponse(await handleReplayAudio());
        break;

      case "OPEN_TTS_TAB":
        sendResponse(await handleOpenTtsTab(message.activate !== false));
        break;

      case "GET_STATUS": {
        const [settings, ttsTab, activeTabs] = await Promise.all([
          getSettings(),
          findGrokTtsTab(),
          chrome.tabs.query({ active: true, currentWindow: true })
        ]);
        const activeTab = activeTabs[0] || null;
        sendResponse({
          ok: true,
          settings,
          ttsTab: ttsTab
            ? { id: ttsTab.id, title: ttsTab.title, discarded: Boolean(ttsTab.discarded) }
            : null,
          activeTab: activeTab
            ? { id: activeTab.id, url: activeTab.url || "", title: activeTab.title || "" }
            : null
        });
        break;
      }

      case "POPUP_SPEAK_ACTIVE_CHUNK": {
        const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!activeTab || !activeTab.id) {
          sendResponse({ ok: false, message: "Không tìm thấy tab đang mở" });
          break;
        }
        try {
          const res = await sendToTabWithAutoInject(activeTab.id, "content-reading.js", {
            type: "READING_SPEAK_ACTIVE"
          });
          sendResponse(res || { ok: false, message: "Tab hiện tại không phải trang Reading" });
        } catch (_err) {
          sendResponse({
            ok: false,
            message: "Tab hiện tại không phải trang Reading hỗ trợ"
          });
        }
        break;
      }

      default:
        sendResponse({ ok: false, message: "Unknown message type" });
    }
  })().catch((err) => {
    sendResponse({ ok: false, message: String(err && err.message ? err.message : err) });
  });

  return true;
});
