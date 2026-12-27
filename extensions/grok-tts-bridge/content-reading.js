(() => {
  if (window.__GROK_READING_TTS_BRIDGE_LOADED__) return;

  const storyEl = document.querySelector(".story");
  if (!storyEl || !storyEl.querySelector(".chunk")) {
    return;
  }

  window.__GROK_READING_TTS_BRIDGE_LOADED__ = true;

  const COPY_TEMPLATE_STORAGE_KEY = "reading_copy_template";
  const DEFAULT_COPY_TEMPLATE = "<slow>\n{{en}}\n</slow>\nNghĩa là: {{vi}}";

  const DEFAULT_SETTINGS = {
    enabled: true,
    sendOnCopyClick: true,
    autoReadOnTyping: false,
    autoReadDelayMs: 250,
    autoPlayFallback: true
  };

  let settings = { ...DEFAULT_SETTINGS };
  let lastSpokenChunkEl = null;
  let lastAutoReadChunkEl = null;
  let autoReadTimer = null;
  let toastTimer = null;

  /* ==================== Settings Sync ==================== */
  function loadSettings() {
    chrome.storage.sync.get(DEFAULT_SETTINGS, (stored) => {
      if (chrome.runtime.lastError) return;
      settings = { ...DEFAULT_SETTINGS, ...stored };
      updateAutoReadBadge();
    });
  }

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "sync") return;
    for (const [key, { newValue }] of Object.entries(changes)) {
      if (key in DEFAULT_SETTINGS && newValue !== undefined) {
        settings[key] = newValue;
      }
    }
    updateAutoReadBadge();
  });

  loadSettings();

  /* ==================== Text & Template Helpers ==================== */
  function normalizeText(str) {
    return (str || "").replace(/\s+/g, " ").trim();
  }

  function getCopyTemplate() {
    const input = document.getElementById("copy-template-input");
    if (input && typeof input.value === "string") {
      return input.value;
    }
    try {
      const saved = localStorage.getItem(COPY_TEMPLATE_STORAGE_KEY);
      if (saved !== null) return saved;
    } catch (_) {}
    return DEFAULT_COPY_TEMPLATE;
  }

  function buildChunkPayload(chunkEl) {
    if (!chunkEl) return "";
    const enText = normalizeText(chunkEl.dataset.enText || chunkEl.textContent);
    const viText = normalizeText(chunkEl.dataset.vi || "");
    const template = getCopyTemplate();
    return template
      .replace(/\{\{en\}\}/g, () => enText)
      .replace(/\{\{vi\}\}/g, () => viText);
  }

  function getAllChunks() {
    return Array.from(storyEl.querySelectorAll(".chunk"));
  }

  function findFirstVisibleChunk() {
    const chunks = getAllChunks();
    for (const chunk of chunks) {
      const rect = chunk.getBoundingClientRect();
      if (rect.bottom > 40 && rect.top < window.innerHeight) {
        return chunk;
      }
    }
    return chunks[0] || null;
  }

  function getCurrentTargetChunk() {
    const typingActive = storyEl.querySelector(".chunk.is-typing-active");
    if (typingActive) return typingActive;
    if (lastSpokenChunkEl && document.contains(lastSpokenChunkEl)) {
      return lastSpokenChunkEl;
    }
    return findFirstVisibleChunk();
  }

  /* ==================== Scoped UI Styles & Toast ==================== */
  function ensureBridgeStyles() {
    if (document.getElementById("grok-tts-bridge-styles")) return;
    const style = document.createElement("style");
    style.id = "grok-tts-bridge-styles";
    style.textContent = `
      .story .chunk.grok-tts-bridge-speaking {
        outline: 2px solid #ea580c;
        outline-offset: 2px;
        border-radius: 5px;
      }

      #grok-tts-bridge-toast {
        position: fixed;
        right: 16px;
        bottom: 16px;
        z-index: 1270;
        max-width: min(360px, calc(100vw - 32px));
        background: #18181b;
        color: #fafafa;
        border: 1px solid rgba(234, 88, 12, 0.5);
        border-radius: 10px;
        padding: 0.6rem 0.85rem;
        box-shadow: 0 10px 26px rgba(15, 23, 42, 0.3);
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        font-size: 0.82rem;
        line-height: 1.4;
        display: flex;
        align-items: center;
        gap: 0.6rem;
        opacity: 0;
        transform: translateY(8px);
        pointer-events: none;
        transition: opacity 0.16s ease, transform 0.16s ease;
      }

      #grok-tts-bridge-toast.is-visible {
        opacity: 1;
        transform: translateY(0);
        pointer-events: auto;
      }

      #grok-tts-bridge-toast.is-error {
        background: #450a0a;
        border-color: rgba(248, 113, 113, 0.45);
      }

      #grok-tts-bridge-toast.is-ok {
        background: #1c1917;
        border-color: rgba(249, 115, 22, 0.55);
      }

      #grok-tts-bridge-toast .grok-tts-toast-action {
        border: 1px solid rgba(255, 255, 255, 0.28);
        background: rgba(255, 255, 255, 0.12);
        color: #ffffff;
        font: inherit;
        font-size: 0.76rem;
        font-weight: 600;
        padding: 0.22rem 0.55rem;
        border-radius: 6px;
        cursor: pointer;
        white-space: nowrap;
        flex-shrink: 0;
      }

      #grok-tts-bridge-toast .grok-tts-toast-action:hover {
        background: rgba(255, 255, 255, 0.24);
      }

      #grok-tts-bridge-badge {
        position: fixed;
        right: 16px;
        bottom: 62px;
        z-index: 1070;
        background: rgba(234, 88, 12, 0.94);
        color: #ffffff;
        border: 1px solid rgba(254, 215, 170, 0.55);
        border-radius: 999px;
        padding: 0.24rem 0.68rem;
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        font-size: 0.73rem;
        font-weight: 600;
        box-shadow: 0 4px 14px rgba(234, 88, 12, 0.3);
        cursor: pointer;
        display: none;
        align-items: center;
        gap: 0.35rem;
        user-select: none;
      }

      #grok-tts-bridge-badge.is-shown {
        display: inline-flex;
      }

      #grok-tts-bridge-badge:hover {
        background: #c2410c;
      }
    `;
    document.head.appendChild(style);
  }

  function showToast(message, options = {}) {
    ensureBridgeStyles();
    const { type = "ok", duration = 2200, actionLabel = "", onAction = null } = options;

    let toast = document.getElementById("grok-tts-bridge-toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "grok-tts-bridge-toast";
      toast.setAttribute("role", "status");
      toast.setAttribute("aria-live", "polite");
      document.body.appendChild(toast);
    }

    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }

    toast.className = type === "error" ? "is-error" : "is-ok";
    toast.innerHTML = "";

    const textSpan = document.createElement("span");
    textSpan.textContent = message;
    toast.appendChild(textSpan);

    if (actionLabel && typeof onAction === "function") {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "grok-tts-toast-action";
      btn.textContent = actionLabel;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        onAction();
      });
      toast.appendChild(btn);
    }

    requestAnimationFrame(() => toast.classList.add("is-visible"));

    toastTimer = setTimeout(() => {
      toast.classList.remove("is-visible");
      toastTimer = null;
    }, duration);
  }

  function updateAutoReadBadge() {
    ensureBridgeStyles();
    let badge = document.getElementById("grok-tts-bridge-badge");
    if (!badge) {
      badge = document.createElement("button");
      badge.id = "grok-tts-bridge-badge";
      badge.type = "button";
      badge.title = "Grok Auto-read đang bật (bấm hoặc nhấn Alt+A để tắt)";
      badge.textContent = "🔊 Grok Auto-read: BẬT";
      badge.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleAutoRead();
      });
      document.body.appendChild(badge);
    }
    const isTyping = storyEl.classList.contains("is-typing-mode");
    badge.classList.toggle(
      "is-shown",
      Boolean(settings.enabled && settings.autoReadOnTyping && isTyping)
    );
  }

  function pulseChunk(chunkEl) {
    if (!chunkEl) return;
    ensureBridgeStyles();
    storyEl.querySelectorAll(".chunk.grok-tts-bridge-speaking").forEach((el) => {
      el.classList.remove("grok-tts-bridge-speaking");
    });
    chunkEl.classList.add("grok-tts-bridge-speaking");
    setTimeout(() => {
      chunkEl.classList.remove("grok-tts-bridge-speaking");
    }, 1200);
  }

  /* ==================== Send to Grok TTS ==================== */
  function speakChunk(chunkEl, sourceLabel = "") {
    if (!settings.enabled || !chunkEl) return;
    const payload = buildChunkPayload(chunkEl);
    if (!payload) return;

    lastSpokenChunkEl = chunkEl;
    pulseChunk(chunkEl);

    const previewEn = normalizeText(chunkEl.dataset.enText || chunkEl.textContent);
    const shortPreview = previewEn.length > 44 ? `${previewEn.slice(0, 44)}…` : previewEn;
    showToast(`🔊 ${sourceLabel ? `${sourceLabel}: ` : ""}${shortPreview}`, {
      type: "ok",
      duration: 1800
    });

    chrome.runtime.sendMessage({ type: "SPEAK_TEXT", text: payload }, (response) => {
      if (chrome.runtime.lastError) {
        showToast("Lỗi kết nối extension — thử tải lại trang", { type: "error", duration: 3000 });
        return;
      }
      if (!response || !response.ok) {
        if (response && response.code === "NO_TTS_TAB") {
          showToast("Chưa mở tab Grok TTS (console.x.ai/.../voice/text-to-speech)", {
            type: "error",
            duration: 4500,
            actionLabel: "Mở ngay",
            onAction: () => {
              chrome.runtime.sendMessage({ type: "OPEN_TTS_TAB", activate: true });
            }
          });
        } else if (response && response.message) {
          showToast(`⚠️ ${response.message}`, { type: "error", duration: 3500 });
        }
      }
    });
  }

  function replayAudio() {
    if (!settings.enabled) return;
    showToast("🔁 Đang phát lại trên Grok TTS...", { type: "ok", duration: 1500 });
    chrome.runtime.sendMessage({ type: "REPLAY_AUDIO" }, (response) => {
      if (chrome.runtime.lastError) return;
      if (!response || !response.ok) {
        if (response && response.code === "NO_TTS_TAB") {
          showToast("Chưa mở tab Grok TTS", {
            type: "error",
            duration: 4000,
            actionLabel: "Mở ngay",
            onAction: () => chrome.runtime.sendMessage({ type: "OPEN_TTS_TAB", activate: true })
          });
        } else if (response && response.message) {
          showToast(`⚠️ ${response.message}`, { type: "error", duration: 3000 });
        }
      }
    });
  }

  function toggleAutoRead() {
    const nextVal = !settings.autoReadOnTyping;
    settings.autoReadOnTyping = nextVal;
    chrome.storage.sync.set({ autoReadOnTyping: nextVal });
    updateAutoReadBadge();
    showToast(
      nextVal
        ? "🔊 Grok Auto-read khi gõ: BẬT (tự đọc khi chuyển cụm)"
        : "🔇 Grok Auto-read khi gõ: TẮT",
      { type: "ok", duration: 2200 }
    );
  }

  function speakAdjacentChunk(delta) {
    const chunks = getAllChunks();
    if (chunks.length === 0) return;
    const current = getCurrentTargetChunk();
    const curIdx = current ? chunks.indexOf(current) : -1;
    const nextIdx =
      curIdx === -1 ? 0 : Math.max(0, Math.min(chunks.length - 1, curIdx + delta));
    const target = chunks[nextIdx];
    if (!target) return;
    const rect = target.getBoundingClientRect();
    if (rect.top < 50 || rect.bottom > window.innerHeight - 50) {
      target.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    speakChunk(target);
  }

  /* ==================== 1. Hook Click / Keydown on .sep (Capture Phase) ==================== */
  function findSepAndChunk(target) {
    if (!target || !(target instanceof Element)) return null;
    const sepEl = target.closest(".story .sep");
    if (!sepEl) return null;
    const chunkEl = sepEl.previousElementSibling;
    if (!chunkEl || !chunkEl.classList.contains("chunk")) return null;
    return { sepEl, chunkEl };
  }

  document.addEventListener(
    "click",
    (e) => {
      if (!settings.enabled || !settings.sendOnCopyClick) return;
      const found = findSepAndChunk(e.target);
      if (!found) return;
      // Do not interfere with the page's built-in clipboard copy handler
      speakChunk(found.chunkEl);
    },
    true
  );

  document.addEventListener(
    "keydown",
    (e) => {
      if (!settings.enabled || !settings.sendOnCopyClick) return;
      if (e.key !== "Enter" && e.key !== " ") return;
      const found = findSepAndChunk(e.target);
      if (!found) return;
      speakChunk(found.chunkEl);
    },
    true
  );

  /* ==================== 2. Keyboard Shortcuts (No mouse needed) ==================== */
  document.addEventListener(
    "keydown",
    (e) => {
      if (!settings.enabled) return;
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;

      // Ignore if typing inside an actual text box (like Copy Template textarea)
      const activeEl = document.activeElement;
      const isTypingSink = activeEl && activeEl.id === "typing-sink";
      if (
        activeEl &&
        !isTypingSink &&
        (activeEl.tagName === "INPUT" ||
          activeEl.tagName === "TEXTAREA" ||
          activeEl.tagName === "SELECT" ||
          activeEl.isContentEditable)
      ) {
        return;
      }

      const code = e.code;
      if (code === "KeyS") {
        e.preventDefault();
        e.stopPropagation();
        const chunk = getCurrentTargetChunk();
        if (chunk) speakChunk(chunk, "Đọc cụm");
      } else if (code === "KeyR") {
        e.preventDefault();
        e.stopPropagation();
        replayAudio();
      } else if (code === "KeyA") {
        e.preventDefault();
        e.stopPropagation();
        toggleAutoRead();
      } else if (code === "KeyN") {
        e.preventDefault();
        e.stopPropagation();
        speakAdjacentChunk(1);
      } else if (code === "KeyP") {
        e.preventDefault();
        e.stopPropagation();
        speakAdjacentChunk(-1);
      }
    },
    true
  );

  /* ==================== 3. Auto-Read on Typing Mode Chunk Change ==================== */
  const storyObserver = new MutationObserver((mutations) => {
    let typingModeChanged = false;
    let newActiveChunk = null;

    for (const m of mutations) {
      if (m.type !== "attributes" || m.attributeName !== "class") continue;
      const target = m.target;
      if (!(target instanceof Element)) continue;

      if (target === storyEl) {
        typingModeChanged = true;
      } else if (
        target.classList.contains("chunk") &&
        target.classList.contains("is-typing-active")
      ) {
        newActiveChunk = target;
      }
    }

    if (typingModeChanged) {
      updateAutoReadBadge();
      if (!storyEl.classList.contains("is-typing-mode")) {
        lastAutoReadChunkEl = null;
        if (autoReadTimer) {
          clearTimeout(autoReadTimer);
          autoReadTimer = null;
        }
        return;
      }
    }

    if (!settings.enabled || !settings.autoReadOnTyping) return;
    if (!storyEl.classList.contains("is-typing-mode")) return;

    const currentActive = newActiveChunk || storyEl.querySelector(".chunk.is-typing-active");
    if (!currentActive || currentActive === lastAutoReadChunkEl) return;

    if (autoReadTimer) clearTimeout(autoReadTimer);
    const delay = Math.max(80, Number(settings.autoReadDelayMs) || 250);
    autoReadTimer = setTimeout(() => {
      autoReadTimer = null;
      if (!settings.enabled || !settings.autoReadOnTyping) return;
      if (!storyEl.classList.contains("is-typing-mode")) return;
      if (!currentActive.classList.contains("is-typing-active")) return;
      if (currentActive === lastAutoReadChunkEl) return;

      lastAutoReadChunkEl = currentActive;
      speakChunk(currentActive, "Auto");
    }, delay);
  });

  storyObserver.observe(storyEl, {
    attributes: true,
    attributeFilter: ["class"],
    subtree: true
  });

  /* ==================== 4. Respond to Popup Actions ==================== */
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || !message.type) return;
    if (message.type === "READING_SPEAK_ACTIVE") {
      const chunk = getCurrentTargetChunk();
      if (!chunk) {
        sendResponse({ ok: false, message: "Không tìm thấy cụm nào trên trang" });
        return;
      }
      speakChunk(chunk, "Đọc cụm");
      sendResponse({ ok: true });
    }
  });
})();
