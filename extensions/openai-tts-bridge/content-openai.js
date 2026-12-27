(() => {
  if (window.__OPENAI_TTS_BRIDGE_LOADED__) return;
  window.__OPENAI_TTS_BRIDGE_LOADED__ = true;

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

  function isInsideAside(el) {
    return Boolean(el && el.closest && el.closest('aside, [role="complementary"]'));
  }

  function getWorkspaceRoot() {
    // platform.openai.com/audio/tts nests an inner <main> (audio player + message composer)
    // alongside a sibling <aside> (Instructions, Model, Voice, Speed) inside the outer <main>.
    const nestedMain = document.querySelector("main main");
    if (nestedMain && isVisible(nestedMain)) {
      return nestedMain;
    }
    const outerMain = document.querySelector("main");
    return outerMain || document.body;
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
    const inner = Array.from(
      el.querySelectorAll('textarea, input, [contenteditable="true"]')
    ).find((child) => isVisible(child) && isEditable(child));
    return inner || null;
  }

  function isButtonDisabled(btn) {
    if (!btn) return true;
    return Boolean(
      btn.disabled ||
        btn.getAttribute("aria-disabled") === "true" ||
        btn.getAttribute("data-disabled") === "true"
    );
  }

  function getButtonLabel(btn) {
    const aria = btn.getAttribute("aria-label") || "";
    const text = btn.innerText || btn.textContent || "";
    const title = btn.getAttribute("title") || "";
    return `${aria} ${text} ${title}`.replace(/\s+/g, " ").trim();
  }

  /* ==================== DOM Finders for OpenAI Platform TTS ==================== */
  function findMessageTextarea() {
    const workspace = getWorkspaceRoot();

    // 1. Exact placeholder / aria-label match inside the inner workspace (never in <aside>)
    const exactCandidates = Array.from(
      workspace.querySelectorAll(
        'textarea[placeholder="Enter your message..."], textarea[aria-label="Enter your message..."]'
      )
    ).filter((el) => isVisible(el) && !isInsideAside(el));
    if (exactCandidates.length > 0) {
      return exactCandidates[0];
    }

    // 2. Case-insensitive match on visible textareas / textboxes outside <aside>
    const allCandidates = Array.from(
      workspace.querySelectorAll('textarea, [contenteditable="true"], [role="textbox"]')
    )
      .filter((el) => isVisible(el) && !isInsideAside(el))
      .map(resolveEditable)
      .filter(Boolean);

    const byLabel = allCandidates.find((el) => {
      const label = getAccessibleLabel(el).toLowerCase();
      if (label.includes("instruction") || label.includes("search") || label.includes("speed")) {
        return false;
      }
      return (
        label.includes("enter your message") ||
        label.includes("message") ||
        label.includes("text to speech") ||
        label.includes("script")
      );
    });
    if (byLabel) return byLabel;

    // 3. Fallback: visible <textarea> inside inner <main> (not inside <aside>, not Instructions)
    const fallbackTextarea = Array.from(document.querySelectorAll("main main textarea, main textarea"))
      .filter((el) => isVisible(el) && !isInsideAside(el))
      .find((el) => {
        const label = getAccessibleLabel(el).toLowerCase();
        return !label.includes("instruction") && !label.includes("search");
      });

    return fallbackTextarea || null;
  }

  function findGenerateButton(inputEl) {
    const workspace = getWorkspaceRoot();

    // 1. Exact aria-label observed on platform.openai.com/audio/tts
    const exactBtn = Array.from(
      workspace.querySelectorAll('button[aria-label="Generate speech"]')
    ).find((btn) => isVisible(btn) && !isInsideAside(btn));
    if (exactBtn) return exactBtn;

    const docExactBtn = Array.from(
      document.querySelectorAll('button[aria-label="Generate speech"]')
    ).find((btn) => isVisible(btn) && !isInsideAside(btn));
    if (docExactBtn) return docExactBtn;

    // 2. Case-insensitive accessible name match inside workspace
    const workspaceBtns = Array.from(workspace.querySelectorAll("button")).filter(
      (btn) => isVisible(btn) && !isInsideAside(btn)
    );

    const byLabel = workspaceBtns.find((btn) => {
      const aria = (btn.getAttribute("aria-label") || "").trim().toLowerCase();
      const title = (btn.getAttribute("title") || "").trim().toLowerCase();
      const txt = (btn.innerText || btn.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
      if (
        aria.includes("stop") ||
        aria.includes("cancel") ||
        aria.includes("play") ||
        aria.includes("pause") ||
        aria.includes("seek") ||
        aria.includes("download")
      ) {
        return false;
      }
      return (
        aria.includes("generate") ||
        aria.includes("speak") ||
        aria === "send" ||
        title.includes("generate") ||
        txt === "generate" ||
        txt === "generate speech"
      );
    });
    if (byLabel) return byLabel;

    // 3. Structural fallback: pill submit button inside the same composer wrapper as the textarea
    if (inputEl) {
      let parent = inputEl.parentElement;
      for (let depth = 0; depth < 4 && parent && parent !== workspace && parent !== document.body; depth++) {
        const nearbyBtns = Array.from(parent.querySelectorAll("button")).filter(
          (btn) => isVisible(btn) && !isInsideAside(btn)
        );
        const pillBtn =
          nearbyBtns.find(
            (btn) =>
              btn.hasAttribute("data-pill") &&
              (btn.getAttribute("data-size") === "lg" || btn.getAttribute("data-variant") === "solid")
          ) ||
          nearbyBtns.find((btn) => btn.type === "submit") ||
          nearbyBtns[nearbyBtns.length - 1];
        if (pillBtn) {
          const lbl = getButtonLabel(pillBtn).toLowerCase();
          if (!lbl.includes("stop") && !lbl.includes("cancel") && !lbl.includes("clear")) {
            return pillBtn;
          }
        }
        parent = parent.parentElement;
      }
    }

    return null;
  }

  function findStopButton(inputEl) {
    const workspace = getWorkspaceRoot();
    const btns = Array.from(workspace.querySelectorAll("button")).filter(
      (btn) => isVisible(btn) && !isInsideAside(btn)
    );
    const byLabel = btns.find((btn) => {
      const aria = (btn.getAttribute("aria-label") || "").trim().toLowerCase();
      const txt = (btn.innerText || btn.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
      return (
        aria === "stop" ||
        aria.startsWith("stop ") ||
        aria === "cancel" ||
        aria.startsWith("cancel ") ||
        txt === "stop" ||
        txt === "cancel"
      );
    });
    if (byLabel) return byLabel;

    // Also check composer wrapper explicitly
    if (inputEl && inputEl.parentElement) {
      const nearby = Array.from(inputEl.parentElement.querySelectorAll("button")).filter(isVisible);
      return (
        nearby.find((btn) => {
          const lbl = getButtonLabel(btn).toLowerCase();
          return lbl.includes("stop") || lbl.includes("cancel");
        }) || null
      );
    }

    return null;
  }

  function findAudioElements() {
    const workspace = getWorkspaceRoot();
    const inWorkspace = Array.from(workspace.querySelectorAll("audio"));
    if (inWorkspace.length > 0) return inWorkspace;
    return Array.from(document.querySelectorAll("audio"));
  }

  function findDownloadAudioLink() {
    const workspace = getWorkspaceRoot();
    return (
      workspace.querySelector('a[aria-label="Download audio"]') ||
      document.querySelector('a[aria-label="Download audio"]') ||
      null
    );
  }

  function findPlayButton() {
    const workspace = getWorkspaceRoot();
    const buttons = Array.from(workspace.querySelectorAll("button")).filter(
      (btn) => isVisible(btn) && !isInsideAside(btn)
    );
    return (
      buttons.find((btn) => {
        const aria = (btn.getAttribute("aria-label") || "").trim().toLowerCase();
        const title = (btn.getAttribute("title") || "").trim().toLowerCase();
        return aria === "play" || aria === "play audio" || title === "play";
      }) || null
    );
  }

  function findPauseButton() {
    const workspace = getWorkspaceRoot();
    const buttons = Array.from(workspace.querySelectorAll("button")).filter(
      (btn) => isVisible(btn) && !isInsideAside(btn)
    );
    return (
      buttons.find((btn) => {
        const aria = (btn.getAttribute("aria-label") || "").trim().toLowerCase();
        const title = (btn.getAttribute("title") || "").trim().toLowerCase();
        return aria === "pause" || aria === "pause audio" || title === "pause";
      }) || null
    );
  }

  function getAudioSnapshot() {
    const downloadLink = findDownloadAudioLink();
    const downloadHref = downloadLink ? downloadLink.getAttribute("href") || "" : "";
    const audios = findAudioElements();
    const audioSigs = audios
      .map((a) => `${a.currentSrc || a.src || ""}|${Number.isFinite(a.duration) ? a.duration : 0}`)
      .join(";");
    return `${downloadHref}::${audioSigs}`;
  }

  function hasReadyAudio() {
    const downloadLink = findDownloadAudioLink();
    if (downloadLink && downloadLink.getAttribute("href")) {
      return true;
    }
    const audios = findAudioElements();
    if (audios.some((a) => Boolean(a.currentSrc || a.src))) {
      return true;
    }
    const playBtn = findPlayButton();
    return Boolean(playBtn && !isButtonDisabled(playBtn));
  }

  function isAudioCurrentlyPlaying() {
    const audios = findAudioElements();
    if (audios.some((a) => !a.paused && !a.ended && a.readyState >= 2)) {
      return true;
    }
    return Boolean(findPauseButton());
  }

  function pauseExistingAudio() {
    const audios = findAudioElements();
    let pausedAny = false;
    for (const a of audios) {
      if (!a.paused && !a.ended) {
        try {
          a.pause();
          pausedAny = true;
        } catch (_) {}
      }
    }
    const pauseBtn = findPauseButton();
    if (pauseBtn && !pausedAny) {
      pauseBtn.click();
    }
  }

  function isCurrentlyGenerating(inputEl) {
    if (findStopButton(inputEl)) return true;
    const genBtn = findGenerateButton(inputEl);
    if (!genBtn) return false;
    const hasText = Boolean(inputEl && normalizeCompare(readEditorText(inputEl)));
    if (genBtn.getAttribute("aria-busy") === "true" || genBtn.getAttribute("data-loading") === "true") {
      return true;
    }
    // When textarea has text, Generate speech button being disabled usually means request in flight
    if (hasText && isButtonDisabled(genBtn)) {
      return true;
    }
    return false;
  }

  /* ==================== React-Safe Text Insertion (Works in Background Tabs) ==================== */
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

    // Reset React's internal _valueTracker so React always detects the change,
    // even when sending the same text consecutively.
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

    // Case 1: Standard React-controlled <textarea> / <input>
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

    // Case 2: Fallback if OpenAI ever switches to contenteditable
    el.focus();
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

    el.textContent = text;
    dispatchInputEvents(el, text);
    return normalizeCompare(readEditorText(el)) === expectedNorm;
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
    // Prefer clicking the visible Play button first so OpenAI's waveform & UI stay synced
    const playBtn = findPlayButton();
    if (playBtn && !isButtonDisabled(playBtn)) {
      playBtn.click();
      await sleep(220);
      if (isAudioCurrentlyPlaying()) {
        return true;
      }
    }

    // Direct native <audio> playback fallback (reliable in background tabs)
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
      if (requestId !== activeRequestId) return; // Superseded by a newer chunk

      const generating = isCurrentlyGenerating(inputEl);
      if (generating) {
        sawGenerating = true;
      }

      const currentSnapshot = getAudioSnapshot();
      const hasNewAudio =
        currentSnapshot !== previousSnapshot && currentSnapshot !== "::" && hasReadyAudio();

      // If OpenAI auto-played the newly generated audio on its own, nothing left to do
      if ((hasNewAudio || sawGenerating) && isAudioCurrentlyPlaying()) {
        return;
      }

      const finishedGenerating = sawGenerating && !generating && hasReadyAudio();

      if (hasNewAudio || finishedGenerating) {
        // Give OpenAI's UI 400ms to auto-play naturally before clicking Play
        await sleep(400);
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

    if (!window.location.pathname.includes("/audio/tts")) {
      return {
        ok: false,
        code: "WRONG_ROUTE",
        message: "Tab OpenAI chưa ở trang /audio/tts"
      };
    }

    const inputEl = findMessageTextarea();
    if (!inputEl) {
      return {
        ok: false,
        code: "INPUT_NOT_FOUND",
        message: 'Không tìm thấy ô nhập "Enter your message..." trên trang OpenAI TTS'
      };
    }

    // Stop any previous generation in flight
    const stopBtn = findStopButton(inputEl);
    if (stopBtn) {
      stopBtn.click();
      for (let i = 0; i < 15; i++) {
        await sleep(120);
        if (!findStopButton(inputEl)) break;
      }
    }

    // Pause any previously playing audio so it won't fool the auto-play detector
    pauseExistingAudio();

    const previousSnapshot = getAudioSnapshot();

    const updated = setEditorText(inputEl, text);
    if (!updated) {
      return {
        ok: false,
        code: "SET_TEXT_FAILED",
        message: "Không thể điền nội dung vào ô nhập trên OpenAI TTS"
      };
    }

    // Wait briefly for React to reconcile state and enable the Generate speech button
    await sleep(100);

    let genBtn = findGenerateButton(inputEl);
    for (let i = 0; i < 6 && (!genBtn || isButtonDisabled(genBtn)); i++) {
      await sleep(50);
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

    return { ok: true, message: "Đã gửi và bấm Generate speech trên OpenAI TTS" };
  }

  async function performReplay() {
    // 1. Direct native <audio> replay from 0:00 (fastest & cleanest)
    const audios = findAudioElements();
    const audio = audios.find((a) => a.currentSrc || a.src) || audios[0];
    if (audio && (audio.currentSrc || audio.src)) {
      try {
        audio.currentTime = 0;
        await audio.play();
        return { ok: true, message: "Đang phát lại từ đầu" };
      } catch (_) {}
    }

    // 2. Fallback to OpenAI player Play / Pause buttons
    const playBtn = findPlayButton();
    if (playBtn && !isButtonDisabled(playBtn)) {
      playBtn.click();
      return { ok: true, message: "Đã bấm Play trên OpenAI TTS" };
    }

    const pauseBtn = findPauseButton();
    if (pauseBtn) {
      pauseBtn.click();
      await sleep(100);
      const nextPlay = findPlayButton();
      if (nextPlay && !isButtonDisabled(nextPlay)) {
        nextPlay.click();
        return { ok: true, message: "Đã phát lại trên OpenAI TTS" };
      }
    }

    return {
      ok: false,
      code: "NO_AUDIO",
      message: "Chưa có âm thanh nào được tạo trên tab OpenAI TTS"
    };
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || !message.type) return;

    (async () => {
      if (message.type === "OPENAI_SPEAK") {
        const result = await performSpeak(
          message.text,
          message.autoPlayFallback !== false,
          message.requestId
        );
        sendResponse(result);
      } else if (message.type === "OPENAI_REPLAY") {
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
