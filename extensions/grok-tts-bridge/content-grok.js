(() => {
  if (window.__GROK_TTS_BRIDGE_LOADED__) return;
  window.__GROK_TTS_BRIDGE_LOADED__ = true;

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

  function getWorkspaceRoot() {
    const main = document.querySelector("main");
    return main && isVisible(main) ? main : document.body;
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
    return el.getAttribute("data-placeholder") || el.getAttribute("placeholder") || "";
  }

  function resolveEditable(el) {
    if (!el) return null;
    if (isEditable(el)) return el;
    const inner = Array.from(
      el.querySelectorAll('[contenteditable="true"], textarea, input')
    ).find((child) => isVisible(child) && isEditable(child));
    return inner || null;
  }

  function hasBaseUiBoolAttr(el, attrName) {
    if (!el) return false;
    const val = el.getAttribute(attrName);
    return val !== null && val !== "false";
  }

  function isButtonDisabled(btn) {
    if (!btn) return true;
    return Boolean(
      btn.disabled ||
        btn.getAttribute("aria-disabled") === "true" ||
        hasBaseUiBoolAttr(btn, "data-disabled")
    );
  }

  function isButtonLoading(btn) {
    if (!btn) return false;
    return Boolean(
      btn.getAttribute("aria-busy") === "true" ||
        hasBaseUiBoolAttr(btn, "data-loading") ||
        btn.querySelector('[data-slot="spinner"]')
    );
  }

  function getButtonText(btn) {
    return (btn.innerText || btn.textContent || "").replace(/\s+/g, " ").trim();
  }

  function getButtonAria(btn) {
    return (btn.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
  }

  function getButtonTitle(btn) {
    return (btn.getAttribute("title") || "").replace(/\s+/g, " ").trim();
  }

  function getAllWorkspaceButtons() {
    const workspace = getWorkspaceRoot();
    return Array.from(workspace.querySelectorAll("button")).filter(isVisible);
  }

  /* ==================== DOM Finders for Grok TTS (console.x.ai) ==================== */
  function findSpeechInput() {
    const workspace = getWorkspaceRoot();

    // 1. Primary selector observed on console.x.ai/.../voice/text-to-speech:
    //    <div role="textbox" aria-multiline="true" contenteditable="true"
    //         data-placeholder="Enter text to convert here...">
    const exactTextbox = Array.from(
      workspace.querySelectorAll('[role="textbox"][contenteditable="true"]')
    ).find(isVisible);
    if (exactTextbox) return exactTextbox;

    // 2. Contenteditable with data-placeholder
    const withPlaceholder = Array.from(
      workspace.querySelectorAll('div[contenteditable="true"][data-placeholder]')
    ).find(isVisible);
    if (withPlaceholder) return withPlaceholder;

    // 3. Match by accessible label / data-placeholder
    const candidates = Array.from(
      workspace.querySelectorAll('[contenteditable="true"], [role="textbox"], textarea')
    )
      .filter(isVisible)
      .map(resolveEditable)
      .filter(Boolean);

    const byLabel = candidates.find((el) => {
      const label = getAccessibleLabel(el).toLowerCase();
      if (label.includes("search") || label.includes("filter")) return false;
      return (
        label.includes("enter text") ||
        label.includes("convert") ||
        label.includes("speech") ||
        label.includes("script")
      );
    });
    if (byLabel) return byLabel;

    // 4. Fallback: visible contenteditable or textarea inside <main>
    const fallback = candidates.find((el) => {
      const label = getAccessibleLabel(el).toLowerCase();
      return !label.includes("search") && !label.includes("filter");
    });
    return fallback || null;
  }

  function findEditButton() {
    const btns = getAllWorkspaceButtons();
    return (
      btns.find((btn) => {
        const txt = getButtonText(btn).toLowerCase();
        const aria = getButtonAria(btn).toLowerCase();
        return txt === "edit" || aria === "edit";
      }) || null
    );
  }

  function findDoneButton() {
    const btns = getAllWorkspaceButtons();
    return (
      btns.find((btn) => {
        const txt = getButtonText(btn).toLowerCase();
        const aria = getButtonAria(btn).toLowerCase();
        return txt === "done" || aria === "done";
      }) || null
    );
  }

  async function ensureEditableInput() {
    let inputEl = findSpeechInput();
    if (inputEl) return inputEl;

    // Post-generation composer may show a read-only view with an "Edit" button
    const editBtn = findEditButton();
    if (editBtn && !isButtonDisabled(editBtn)) {
      editBtn.click();
      for (let i = 0; i < 12; i++) {
        await sleep(60);
        inputEl = findSpeechInput();
        if (inputEl) return inputEl;
      }
    }

    return null;
  }

  function findGenerateButton(inputEl) {
    const btns = getAllWorkspaceButtons();

    // 1. Exact i18n labels verified from Grok TTS bundle ("Generate audio", "Regenerate")
    const exactMatch = btns.find((btn) => {
      const txt = getButtonText(btn).toLowerCase();
      const aria = getButtonAria(btn).toLowerCase();
      return (
        /^(generate audio|regenerate)$/i.test(txt) ||
        /^(generate audio|regenerate)$/i.test(aria)
      );
    });
    if (exactMatch) return exactMatch;

    // 2. Partial match on Generate / Regenerate (excluding Stop/Pause/Download/Implement)
    const partialMatch = btns.find((btn) => {
      const txt = getButtonText(btn).toLowerCase();
      const aria = getButtonAria(btn).toLowerCase();
      const combined = `${aria} ${txt}`.trim();
      if (
        combined.includes("stop") ||
        combined.includes("cancel") ||
        combined.includes("download") ||
        combined.includes("implement") ||
        combined.includes("voice") ||
        combined.includes("effect")
      ) {
        return false;
      }
      return combined.includes("generate") || combined.includes("regenerate");
    });
    if (partialMatch) return partialMatch;

    // 3. Structural fallback: accent full-width pill button inside composer card
    if (inputEl) {
      let parent = inputEl.parentElement;
      const workspace = getWorkspaceRoot();
      for (let depth = 0; depth < 5 && parent && parent !== workspace && parent !== document.body; depth++) {
        const nearbyBtns = Array.from(parent.querySelectorAll("button")).filter(isVisible);
        const accentBtn = nearbyBtns.find((btn) => {
          const cls = typeof btn.className === "string" ? btn.className : "";
          const txt = getButtonText(btn).toLowerCase();
          if (
            txt.includes("voice") ||
            txt.includes("effect") ||
            txt.includes("output") ||
            txt.includes("stop") ||
            txt.includes("cancel") ||
            txt === "edit" ||
            txt === "done"
          ) {
            return false;
          }
          return cls.includes("--btn-accent") || cls.includes("flex-1");
        });
        if (accentBtn) return accentBtn;
        parent = parent.parentElement;
      }
    }

    return null;
  }

  function findStopGeneratingButton() {
    const btns = getAllWorkspaceButtons();
    return (
      btns.find((btn) => {
        const txt = getButtonText(btn).toLowerCase();
        const aria = getButtonAria(btn).toLowerCase();
        const title = getButtonTitle(btn).toLowerCase();
        return (
          txt === "stop generating" ||
          aria === "stop generating" ||
          title === "stop generating" ||
          txt === "stop" ||
          aria === "stop" ||
          aria.startsWith("stop ") ||
          txt === "cancel" ||
          aria === "cancel"
        );
      }) || null
    );
  }

  function findPlayButton() {
    const btns = getAllWorkspaceButtons();
    return (
      btns.find((btn) => {
        const txt = getButtonText(btn).toLowerCase();
        const aria = getButtonAria(btn).toLowerCase();
        const title = getButtonTitle(btn).toLowerCase();
        return (
          aria === "play" ||
          aria === "play audio" ||
          title === "play" ||
          title === "play audio" ||
          txt === "play" ||
          txt === "play audio"
        );
      }) || null
    );
  }

  function findPauseButton() {
    const btns = getAllWorkspaceButtons();
    return (
      btns.find((btn) => {
        const txt = getButtonText(btn).toLowerCase();
        const aria = getButtonAria(btn).toLowerCase();
        const title = getButtonTitle(btn).toLowerCase();
        return (
          aria === "pause" ||
          aria === "pause audio" ||
          title === "pause" ||
          title === "pause audio" ||
          txt === "pause" ||
          txt === "pause audio"
        );
      }) || null
    );
  }

  function findDownloadButton() {
    const workspace = getWorkspaceRoot();
    const candidates = Array.from(workspace.querySelectorAll("button, a")).filter(isVisible);
    return (
      candidates.find((el) => {
        const txt = getButtonText(el).toLowerCase();
        const aria = getButtonAria(el).toLowerCase();
        const title = getButtonTitle(el).toLowerCase();
        return (
          aria.includes("download audio") ||
          title.includes("download audio") ||
          txt === "download audio" ||
          aria === "download"
        );
      }) || null
    );
  }

  function findAudioElements() {
    const workspace = getWorkspaceRoot();
    const inWorkspace = Array.from(workspace.querySelectorAll("audio"));
    if (inWorkspace.length > 0) return inWorkspace;
    return Array.from(document.querySelectorAll("audio"));
  }

  function getPlayerTimestampText() {
    const workspace = getWorkspaceRoot();
    const nodes = workspace.querySelectorAll("p, span, div");
    for (const node of nodes) {
      if (node.children.length > 0) continue;
      const txt = (node.textContent || "").trim();
      if (/^(?:\d{1,2}:\d{2}|--:--)\s*\/\s*(?:\d{1,2}:\d{2}|--:--)$/.test(txt)) {
        return txt;
      }
    }
    return "";
  }

  function getPlayerSnapshot() {
    const timestamp = getPlayerTimestampText();
    const dl = findDownloadButton();
    const dlState = dl ? `${dl.getAttribute("href") || ""}:${!isButtonDisabled(dl)}` : "";
    const audios = findAudioElements()
      .map((a) => `${a.currentSrc || a.src || ""}|${Number.isFinite(a.duration) ? a.duration : 0}`)
      .join(";");
    return `${timestamp}::${dlState}::${audios}`;
  }

  function hasReadyAudio() {
    const playBtn = findPlayButton();
    if (playBtn && !isButtonDisabled(playBtn)) return true;

    const pauseBtn = findPauseButton();
    if (pauseBtn) return true;

    const dl = findDownloadButton();
    if (dl && !isButtonDisabled(dl)) return true;

    const ts = getPlayerTimestampText();
    if (ts && !ts.endsWith("--:--")) return true;

    const audios = findAudioElements();
    return audios.some((a) => Boolean(a.currentSrc || a.src));
  }

  function isAudioCurrentlyPlaying() {
    if (findPauseButton()) return true;
    const audios = findAudioElements();
    return audios.some((a) => !a.paused && !a.ended && a.readyState >= 2);
  }

  function isCurrentlyGenerating(inputEl) {
    if (findStopGeneratingButton()) return true;

    const genBtn = findGenerateButton(inputEl);
    if (genBtn && isButtonLoading(genBtn)) return true;

    const workspace = getWorkspaceRoot();
    const btns = Array.from(workspace.querySelectorAll("button")).filter(isVisible);
    if (
      btns.some((btn) => {
        const txt = getButtonText(btn).toLowerCase();
        return txt.includes("generating");
      })
    ) {
      return true;
    }

    return false;
  }

  function pauseExistingAudio() {
    const pauseBtn = findPauseButton();
    if (pauseBtn && !isButtonDisabled(pauseBtn)) {
      pauseBtn.click();
    }
    for (const a of findAudioElements()) {
      if (!a.paused && !a.ended) {
        try {
          a.pause();
        } catch (_) {}
      }
    }
  }

  /* ==================== Robust Text Insertion (ContentEditable + React/Zustand) ==================== */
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

    const tracker = el._valueTracker;
    if (tracker && typeof tracker.setValue === "function") {
      tracker.setValue(value === "" ? " " : "");
    }

    if (descriptor && typeof descriptor.set === "function") {
      descriptor.set.call(el, value);
    } else {
      el.value = value;
    }
  }

  function dispatchInputEvents(el, text) {
    try {
      el.dispatchEvent(
        new InputEvent("beforeinput", {
          bubbles: true,
          cancelable: true,
          inputType: "insertReplacementText",
          data: text
        })
      );
    } catch (_) {}

    try {
      el.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          cancelable: true,
          inputType: "insertText",
          data: text
        })
      );
    } catch (_) {
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }

    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function selectAllContentEditable(el) {
    try {
      const sel = window.getSelection();
      if (!sel) return;
      const range = document.createRange();
      range.selectNodeContents(el);
      sel.removeAllRanges();
      sel.addRange(range);
    } catch (_) {}
  }

  function collapseCaretToEnd(el) {
    try {
      const sel = window.getSelection();
      if (!sel) return;
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    } catch (_) {}
  }

  function trySyntheticPaste(el, text) {
    try {
      selectAllContentEditable(el);
      const dt = new DataTransfer();
      dt.setData("text/plain", text);
      const pasteEvt = new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: dt
      });
      el.dispatchEvent(pasteEvt);
    } catch (_) {}
  }

  function setEditorText(el, text) {
    const expectedNorm = normalizeCompare(text);

    // Case 1: Standard <textarea> / <input> (fallback if UI ever changes)
    if (el.tagName === "TEXTAREA" || el.tagName === "INPUT") {
      try {
        el.focus({ preventScroll: true });
      } catch (_) {
        el.focus();
      }
      setNativeValue(el, text);
      try {
        el.selectionStart = text.length;
        el.selectionEnd = text.length;
      } catch (_) {}
      dispatchInputEvents(el, text);
      return normalizeCompare(readEditorText(el)) === expectedNorm;
    }

    // Case 2: Grok TTS contenteditable <div> backed by React + Zustand
    try {
      el.focus({ preventScroll: true });
    } catch (_) {
      el.focus();
    }

    // Strategy A: Select all + execCommand('insertText')
    // Natively replaces existing content (including inline tags) and triggers React onInput
    try {
      selectAllContentEditable(el);
      document.execCommand("insertText", false, text);
    } catch (_) {}

    if (normalizeCompare(readEditorText(el)) === expectedNorm) {
      collapseCaretToEnd(el);
      return true;
    }

    // Strategy B: Synthetic paste event
    trySyntheticPaste(el, text);
    if (normalizeCompare(readEditorText(el)) === expectedNorm) {
      dispatchInputEvents(el, text);
      collapseCaretToEnd(el);
      return true;
    }

    // Strategy C: Direct textContent replacement + input events (reliable in background tabs)
    el.textContent = text;
    dispatchInputEvents(el, text);
    collapseCaretToEnd(el);
    return normalizeCompare(readEditorText(el)) === expectedNorm;
  }

  function nudgeEditorState(el, text) {
    // If DOM has the text but React/Zustand hasn't enabled Generate audio yet,
    // re-trigger paste / input events so Zustand actions.setText() syncs.
    try {
      el.focus({ preventScroll: true });
    } catch (_) {
      el.focus();
    }
    el.textContent = text;
    dispatchInputEvents(el, text);
    collapseCaretToEnd(el);
  }

  function triggerSubmitShortcut(el) {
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
  async function playCurrentAudio() {
    // 1. Prefer visible Play button (Grok TTS uses Web Audio API / AudioContext)
    const playBtn = findPlayButton();
    if (playBtn && !isButtonDisabled(playBtn)) {
      playBtn.click();
      await sleep(220);
      if (isAudioCurrentlyPlaying()) {
        return true;
      }
    }

    // 2. Native <audio> fallback if ever mounted
    const audios = findAudioElements();
    const latestAudio = audios.find((a) => a.currentSrc || a.src) || audios[0];
    if (latestAudio && (latestAudio.currentSrc || latestAudio.src)) {
      try {
        latestAudio.currentTime = 0;
        await latestAudio.play();
        return true;
      } catch (_) {}
    }

    return false;
  }

  async function ensureAudioPlaysAfterGeneration(requestId, previousSnapshot, inputEl) {
    const startTime = Date.now();
    const maxWaitMs = 30000;
    let sawGenerating = false;

    while (Date.now() - startTime < maxWaitMs) {
      if (requestId !== activeRequestId) return; // Superseded by newer chunk

      const generating = isCurrentlyGenerating(inputEl);
      if (generating) {
        sawGenerating = true;
      }

      // Grok TTS streams via Web Audio API and typically starts playing automatically
      if (isAudioCurrentlyPlaying()) {
        return;
      }

      const currentSnapshot = getPlayerSnapshot();
      const snapshotChanged = currentSnapshot !== previousSnapshot && hasReadyAudio();
      const finishedGenerating = sawGenerating && !generating && hasReadyAudio();

      if (snapshotChanged || finishedGenerating) {
        // Give Grok TTS 450ms to start streaming/playing naturally before clicking Play
        await sleep(450);
        if (requestId !== activeRequestId) return;

        if (isAudioCurrentlyPlaying()) {
          return;
        }

        await playCurrentAudio();
        return;
      }

      await sleep(180);
    }
  }

  /* ==================== Main Actions ==================== */
  async function performSpeak(text, autoPlayFallback, requestId) {
    activeRequestId = requestId || Date.now();

    if (!window.location.pathname.includes("/voice/text-to-speech")) {
      return {
        ok: false,
        code: "WRONG_ROUTE",
        message: "Tab Grok Console chưa ở trang /voice/text-to-speech"
      };
    }

    // Stop any previous generation in flight
    const stopBtn = findStopGeneratingButton();
    if (stopBtn && !isButtonDisabled(stopBtn)) {
      stopBtn.click();
      for (let i = 0; i < 15; i++) {
        await sleep(120);
        if (!findStopGeneratingButton()) break;
      }
    }

    // Pause any previously playing audio so it won't fool the auto-play detector
    pauseExistingAudio();

    const inputEl = await ensureEditableInput();
    if (!inputEl) {
      return {
        ok: false,
        code: "INPUT_NOT_FOUND",
        message: 'Không tìm thấy ô nhập "Enter text to convert here..." trên trang Grok TTS'
      };
    }

    const previousSnapshot = getPlayerSnapshot();

    const updated = setEditorText(inputEl, text);
    if (!updated) {
      return {
        ok: false,
        code: "SET_TEXT_FAILED",
        message: "Không thể điền nội dung vào ô nhập trên Grok TTS"
      };
    }

    // Wait briefly for React/Zustand to reconcile state and enable "Generate audio"
    await sleep(90);

    let genBtn = findGenerateButton(inputEl);

    // If composer is in an Edit sub-state showing only "Done", commit it first
    if (!genBtn) {
      const doneBtn = findDoneButton();
      if (doneBtn && !isButtonDisabled(doneBtn)) {
        doneBtn.click();
        await sleep(140);
        genBtn = findGenerateButton(inputEl);
      }
    }

    for (let i = 0; i < 8 && (!genBtn || isButtonDisabled(genBtn)); i++) {
      if (i === 2) {
        // Nudge React/Zustand in case background-tab execCommand did not fire onInput
        nudgeEditorState(inputEl, text);
      } else if (i === 4) {
        trySyntheticPaste(inputEl, text);
        dispatchInputEvents(inputEl, text);
      }
      await sleep(70);
      genBtn = findGenerateButton(inputEl);
    }

    if (genBtn && !isButtonDisabled(genBtn)) {
      genBtn.click();
    } else {
      triggerSubmitShortcut(inputEl);
    }

    if (autoPlayFallback) {
      // Run asynchronously without blocking the message response
      ensureAudioPlaysAfterGeneration(activeRequestId, previousSnapshot, inputEl);
    }

    return { ok: true, message: "Đã gửi và bấm Generate audio trên Grok TTS" };
  }

  async function performReplay() {
    // 1. Direct native <audio> replay if any exists
    const audios = findAudioElements();
    const audio = audios.find((a) => a.currentSrc || a.src) || audios[0];
    if (audio && (audio.currentSrc || audio.src)) {
      try {
        audio.currentTime = 0;
        await audio.play();
        return { ok: true, message: "Đang phát lại từ đầu" };
      } catch (_) {}
    }

    // 2. Grok TTS player Play / Pause controls (Web Audio API)
    const playBtn = findPlayButton();
    if (playBtn && !isButtonDisabled(playBtn)) {
      playBtn.click();
      return { ok: true, message: "Đã bấm Play trên Grok TTS" };
    }

    const pauseBtn = findPauseButton();
    if (pauseBtn && !isButtonDisabled(pauseBtn)) {
      pauseBtn.click();
      await sleep(120);
      const nextPlay = findPlayButton();
      if (nextPlay && !isButtonDisabled(nextPlay)) {
        nextPlay.click();
        return { ok: true, message: "Đã phát lại trên Grok TTS" };
      }
    }

    return {
      ok: false,
      code: "NO_AUDIO",
      message: "Chưa có âm thanh nào được tạo trên tab Grok TTS"
    };
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || !message.type) return;

    (async () => {
      if (message.type === "GROK_SPEAK") {
        const result = await performSpeak(
          message.text,
          message.autoPlayFallback !== false,
          message.requestId
        );
        sendResponse(result);
      } else if (message.type === "GROK_REPLAY") {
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
