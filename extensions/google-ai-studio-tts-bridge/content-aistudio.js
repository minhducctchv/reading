(() => {
  if (window.__AISTUDIO_TTS_BRIDGE_LOADED__) return;
  window.__AISTUDIO_TTS_BRIDGE_LOADED__ = true;

  let activeRequestId = 0;

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function isVisible(el) {
    if (!el || !(el instanceof Element)) return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function normalizeCompare(str) {
    return (str || "").replace(/\r\n/g, "\n").replace(/\s+/g, " ").trim();
  }

  function isEditable(el) {
    if (!el || !(el instanceof Element)) return false;
    return el.tagName === "TEXTAREA" || el.tagName === "INPUT" || el.isContentEditable;
  }

  function getAccessibleLabel(el) {
    const aria = el.getAttribute("aria-label");
    if (aria) return aria;
    const labelledBy = el.getAttribute("aria-labelledby");
    if (labelledBy) {
      const text = labelledBy
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent || "")
        .join(" ")
        .trim();
      if (text) return text;
    }
    return el.getAttribute("placeholder") || "";
  }

  function resolveEditable(el) {
    if (!el) return null;
    if (isEditable(el)) return el;
    const inner = Array.from(el.querySelectorAll('textarea, input, [contenteditable="true"]')).find(
      (child) => isVisible(child) && isEditable(child)
    );
    return inner || null;
  }

  /* ==================== DOM Finders for AI Studio Generate Speech ==================== */
  function findSpeechTextInput() {
    // 1. Exact aria-label match observed on aistudio.google.com/generate-speech
    const exactList = Array.from(document.querySelectorAll('[aria-label="Speech block text"]')).filter(isVisible);
    for (const el of exactList) {
      const editable = resolveEditable(el);
      if (editable) return editable;
    }

    // 2. Case-insensitive match on aria-label / aria-labelledby / placeholder
    const candidates = Array.from(
      document.querySelectorAll('textarea, [contenteditable="true"], [role="textbox"]')
    )
      .filter(isVisible)
      .map(resolveEditable)
      .filter(Boolean);

    const byLabel = candidates.find((el) => {
      const label = getAccessibleLabel(el).toLowerCase();
      return label.includes("speech block") || label.includes("script") || label.includes("speech");
    });
    if (byLabel) return byLabel;

    // 3. Inside a "Speech block" region
    const regions = Array.from(document.querySelectorAll('[role="region"], section, ms-speech-block, .speech-block'));
    for (const region of regions) {
      const rLabel = getAccessibleLabel(region).toLowerCase();
      if (rLabel.includes("speech block")) {
        const inner = Array.from(
          region.querySelectorAll('textarea, [contenteditable="true"], [role="textbox"]')
        )
          .filter(isVisible)
          .map(resolveEditable)
          .find(Boolean);
        if (inner) return inner;
      }
    }

    // 4. Fallback: primary multiline textbox inside main workspace
    const main = document.querySelector("main") || document.body;
    const inMain = Array.from(
      main.querySelectorAll('textarea, [contenteditable="true"][role="textbox"], [contenteditable="true"]')
    )
      .filter(isVisible)
      .map(resolveEditable)
      .find((el) => {
        if (!el) return false;
        const label = getAccessibleLabel(el).toLowerCase();
        // Exclude style/system/search inputs if clearly labeled
        if (label.includes("style") || label.includes("search") || label.includes("instruction")) return false;
        return true;
      });
    return inMain || null;
  }

  function getButtonLabel(btn) {
    const aria = btn.getAttribute("aria-label") || "";
    const text = btn.innerText || btn.textContent || "";
    const title = btn.getAttribute("title") || "";
    return `${aria} ${text} ${title}`.replace(/\s+/g, " ").trim();
  }

  function findRunButton() {
    // 1. Angular component used across Google AI Studio
    const msRunBtn = Array.from(document.querySelectorAll("ms-run-button button, button.run-button")).find(isVisible);
    if (msRunBtn) {
      const lbl = getButtonLabel(msRunBtn).toLowerCase();
      if (!lbl.includes("stop") && !lbl.includes("cancel")) {
        return msRunBtn;
      }
    }

    // 2. Visible buttons with "Run" or "Send prompt"
    const buttons = Array.from(document.querySelectorAll("button")).filter(isVisible);
    const byRun = buttons.find((btn) => {
      const aria = (btn.getAttribute("aria-label") || "").trim().toLowerCase();
      const desc = (btn.getAttribute("aria-description") || btn.getAttribute("title") || "").toLowerCase();
      const txt = (btn.innerText || btn.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
      if (aria === "run" || aria.startsWith("run ")) return true;
      if (desc.includes("send prompt")) return true;
      if (/^run(\s|$)/.test(txt) && !txt.includes("settings")) return true;
      return false;
    });
    return byRun || null;
  }

  function findStopButton() {
    const msRunBtn = Array.from(document.querySelectorAll("ms-run-button button, button.run-button")).find(isVisible);
    if (msRunBtn) {
      const lbl = getButtonLabel(msRunBtn).toLowerCase();
      if (lbl.includes("stop") || lbl.includes("cancel")) {
        return msRunBtn;
      }
    }

    const buttons = Array.from(document.querySelectorAll("button")).filter(isVisible);
    return (
      buttons.find((btn) => {
        const aria = (btn.getAttribute("aria-label") || "").trim().toLowerCase();
        const txt = (btn.innerText || btn.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
        return aria === "stop" || aria.startsWith("stop ") || txt === "stop";
      }) || null
    );
  }

  function findAudioElements() {
    return Array.from(document.querySelectorAll("audio"));
  }

  function findPlayButton() {
    const buttons = Array.from(document.querySelectorAll("button")).filter(isVisible);
    return (
      buttons.find((btn) => {
        const aria = (btn.getAttribute("aria-label") || "").trim().toLowerCase();
        const title = (btn.getAttribute("title") || "").trim().toLowerCase();
        return aria === "play" || aria === "play audio" || title === "play";
      }) || null
    );
  }

  function findPauseButton() {
    const buttons = Array.from(document.querySelectorAll("button")).filter(isVisible);
    return (
      buttons.find((btn) => {
        const aria = (btn.getAttribute("aria-label") || "").trim().toLowerCase();
        const title = (btn.getAttribute("title") || "").trim().toLowerCase();
        return aria === "pause" || aria === "pause audio" || title === "pause";
      }) || null
    );
  }

  function isAudioCurrentlyPlaying() {
    const audios = findAudioElements();
    if (audios.some((a) => !a.paused && !a.ended && a.currentTime >= 0)) {
      return true;
    }
    return Boolean(findPauseButton());
  }

  /* ==================== Robust Text Insertion (Works in Background Tabs) ==================== */
  function readEditorText(el) {
    if (el.tagName === "TEXTAREA" || el.tagName === "INPUT") {
      return el.value || "";
    }
    return el.innerText || el.textContent || "";
  }

  function setNativeValue(el, value) {
    const proto =
      el.tagName === "TEXTAREA"
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
    if (descriptor && typeof descriptor.set === "function") {
      descriptor.set.call(el, value);
    } else {
      el.value = value;
    }
  }

  function dispatchInputEvents(el, text) {
    try {
      el.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          cancelable: true,
          inputType: "insertReplacementText",
          data: text
        })
      );
    } catch (_) {
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function setEditorText(el, text) {
    const expectedNorm = normalizeCompare(text);

    // Case 1: Standard <textarea> / <input>
    if (el.tagName === "TEXTAREA" || el.tagName === "INPUT") {
      el.focus();
      setNativeValue(el, text);
      try {
        el.selectionStart = text.length;
        el.selectionEnd = text.length;
      } catch (_) {}
      dispatchInputEvents(el, text);
      return normalizeCompare(readEditorText(el)) === expectedNorm;
    }

    // Case 2: contenteditable / rich Angular editor
    el.focus();

    // Strategy A: Selection + execCommand('insertText')
    try {
      const sel = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(el);
      sel.removeAllRanges();
      sel.addRange(range);
      document.execCommand("insertText", false, text);
    } catch (_) {}

    if (normalizeCompare(readEditorText(el)) === expectedNorm) {
      dispatchInputEvents(el, text);
      return true;
    }

    // Strategy B: Synthetic paste event (works for editors listening to paste)
    try {
      const sel = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(el);
      sel.removeAllRanges();
      sel.addRange(range);

      const dt = new DataTransfer();
      dt.setData("text/plain", text);
      const pasteEvt = new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: dt
      });
      el.dispatchEvent(pasteEvt);
    } catch (_) {}

    if (normalizeCompare(readEditorText(el)) === expectedNorm) {
      dispatchInputEvents(el, text);
      return true;
    }

    // Strategy C: Direct text replacement + input events (reliable in background tabs)
    el.textContent = text;
    dispatchInputEvents(el, text);
    return normalizeCompare(readEditorText(el)) === expectedNorm;
  }

  function triggerCtrlEnter(el) {
    const evtInit = {
      key: "Enter",
      code: "Enter",
      keyCode: 13,
      which: 13,
      ctrlKey: true,
      bubbles: true,
      cancelable: true
    };
    el.dispatchEvent(new KeyboardEvent("keydown", evtInit));
    el.dispatchEvent(new KeyboardEvent("keyup", evtInit));
  }

  /* ==================== Auto-Play Fallback After Generation ==================== */
  async function ensureAudioPlaysAfterGeneration(requestId, previousAudioSnapshot) {
    const startTime = Date.now();
    const maxWaitMs = 25000;
    let sawGenerating = false;

    while (Date.now() - startTime < maxWaitMs) {
      if (requestId !== activeRequestId) return; // Superseded by newer chunk

      const stopBtn = findStopButton();
      const runBtn = findRunButton();
      const isRunDisabled = runBtn ? runBtn.disabled || runBtn.getAttribute("aria-disabled") === "true" : false;

      if (stopBtn || isRunDisabled) {
        sawGenerating = true;
      }

      const audios = findAudioElements();
      const currentSrcs = audios.map((a) => `${a.currentSrc || a.src || ""}|${a.duration || 0}`).join(";");

      // If audio is already playing on its own, AI Studio auto-played it — nothing to do!
      if (sawGenerating && isAudioCurrentlyPlaying()) {
        return;
      }

      // Detect completion: either audio source changed OR generation finished
      const audioChanged = currentSrcs && currentSrcs !== previousAudioSnapshot;
      const finishedGenerating = sawGenerating && !stopBtn && !isRunDisabled;

      if (audioChanged || finishedGenerating) {
        // Give AI Studio 450ms to auto-play naturally before intervening
        await sleep(450);
        if (requestId !== activeRequestId) return;

        if (isAudioCurrentlyPlaying()) {
          return;
        }

        const latestAudio = findAudioElements().find((a) => a.currentSrc || a.src);
        if (latestAudio) {
          try {
            latestAudio.currentTime = 0;
            await latestAudio.play();
            return;
          } catch (_) {}
        }

        const playBtn = findPlayButton();
        if (playBtn && !playBtn.disabled) {
          playBtn.click();
        }
        return;
      }

      await sleep(220);
    }
  }

  /* ==================== Main Actions ==================== */
  async function performSpeak(text, autoPlayFallback, requestId) {
    activeRequestId = requestId || Date.now();

    if (!window.location.pathname.includes("generate-speech")) {
      return {
        ok: false,
        code: "WRONG_ROUTE",
        message: "Tab AI Studio chưa ở trang /generate-speech"
      };
    }

    const inputEl = findSpeechTextInput();
    if (!inputEl) {
      return {
        ok: false,
        code: "INPUT_NOT_FOUND",
        message: 'Không tìm thấy ô "Speech block text" trên trang AI Studio'
      };
    }

    // If a previous generation is currently running, stop it first
    const stopBtn = findStopButton();
    if (stopBtn) {
      stopBtn.click();
      for (let i = 0; i < 15; i++) {
        await sleep(120);
        if (!findStopButton()) break;
      }
    }

    const previousAudioSnapshot = findAudioElements()
      .map((a) => `${a.currentSrc || a.src || ""}|${a.duration || 0}`)
      .join(";");

    const updated = setEditorText(inputEl, text);
    if (!updated) {
      return {
        ok: false,
        code: "SET_TEXT_FAILED",
        message: "Không thể điền nội dung vào ô Speech block text"
      };
    }

    // Let Angular change detection update the Run button state
    await sleep(110);

    const runBtn = findRunButton();
    if (runBtn && !runBtn.disabled && runBtn.getAttribute("aria-disabled") !== "true") {
      runBtn.click();
    } else {
      triggerCtrlEnter(inputEl);
    }

    if (autoPlayFallback) {
      // Run asynchronously without blocking the message response
      ensureAudioPlaysAfterGeneration(activeRequestId, previousAudioSnapshot);
    }

    return { ok: true, message: "Đã gửi và bấm Run trên AI Studio" };
  }

  async function performReplay() {
    // 1. Direct <audio> replay from 0:00 (fastest & cleanest)
    const audios = findAudioElements();
    const audio = audios.find((a) => a.currentSrc || a.src) || audios[0];
    if (audio && (audio.currentSrc || audio.src)) {
      try {
        audio.currentTime = 0;
        await audio.play();
        return { ok: true, message: "Đang phát lại từ đầu" };
      } catch (_) {}
    }

    // 2. Fallback to UI Play/Pause button
    const playBtn = findPlayButton();
    if (playBtn && !playBtn.disabled) {
      playBtn.click();
      return { ok: true, message: "Đã bấm Play trên AI Studio" };
    }

    const pauseBtn = findPauseButton();
    if (pauseBtn) {
      pauseBtn.click();
      await sleep(100);
      const nextPlay = findPlayButton();
      if (nextPlay) {
        nextPlay.click();
        return { ok: true, message: "Đã phát lại trên AI Studio" };
      }
    }

    return {
      ok: false,
      code: "NO_AUDIO",
      message: "Chưa có âm thanh nào được tạo trên tab AI Studio"
    };
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || !message.type) return;

    (async () => {
      if (message.type === "AISTUDIO_SPEAK") {
        const result = await performSpeak(
          message.text,
          message.autoPlayFallback !== false,
          message.requestId
        );
        sendResponse(result);
      } else if (message.type === "AISTUDIO_REPLAY") {
        const result = await performReplay();
        sendResponse(result);
      }
    })().catch((err) => {
      sendResponse({
        ok: false,
        code: "EXCEPTION",
        message: String(err && err.message ? err.message : err)
      });
    });

    return true;
  });
})();
