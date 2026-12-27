const optEnabled = document.getElementById("opt-enabled");
const optCopyClick = document.getElementById("opt-copy-click");
const optAutoRead = document.getElementById("opt-auto-read");
const optAutoPlay = document.getElementById("opt-autoplay");

const statusDot = document.getElementById("status-dot");
const statusText = document.getElementById("status-text");
const openTtsBtn = document.getElementById("open-tts-btn");
const btnSpeak = document.getElementById("btn-speak");
const btnReplay = document.getElementById("btn-replay");
const feedbackEl = document.getElementById("feedback");

function showFeedback(text, isError = false) {
  feedbackEl.textContent = text;
  feedbackEl.classList.toggle("err", isError);
}

function refreshStatus() {
  chrome.runtime.sendMessage({ type: "GET_STATUS" }, (res) => {
    if (chrome.runtime.lastError || !res || !res.ok) {
      statusDot.className = "dot warn";
      statusText.textContent = "Không đọc được trạng thái";
      return;
    }

    const { settings, ttsTab } = res;
    optEnabled.checked = Boolean(settings.enabled);
    optCopyClick.checked = Boolean(settings.sendOnCopyClick);
    optAutoRead.checked = Boolean(settings.autoReadOnTyping);
    optAutoPlay.checked = Boolean(settings.autoPlayFallback);

    if (ttsTab) {
      if (ttsTab.discarded) {
        statusDot.className = "dot warn";
        statusText.textContent = "Tab OpenAI TTS đang tạm ngủ";
        openTtsBtn.textContent = "Đánh thức";
      } else {
        statusDot.className = "dot ok";
        statusText.textContent = "Đã nối tab OpenAI TTS";
        openTtsBtn.textContent = "Xem tab";
      }
    } else {
      statusDot.className = "dot warn";
      statusText.textContent = "Chưa mở tab OpenAI TTS";
      openTtsBtn.textContent = "Mở ngay";
    }
  });
}

function bindToggle(checkbox, key) {
  checkbox.addEventListener("change", () => {
    chrome.storage.sync.set({ [key]: checkbox.checked }, () => {
      showFeedback("Đã lưu cài đặt");
    });
  });
}

bindToggle(optEnabled, "enabled");
bindToggle(optCopyClick, "sendOnCopyClick");
bindToggle(optAutoRead, "autoReadOnTyping");
bindToggle(optAutoPlay, "autoPlayFallback");

openTtsBtn.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "OPEN_TTS_TAB", activate: true }, () => {
    window.close();
  });
});

btnSpeak.addEventListener("click", () => {
  showFeedback("Đang gửi cụm hiện tại...");
  chrome.runtime.sendMessage({ type: "POPUP_SPEAK_ACTIVE_CHUNK" }, (res) => {
    if (chrome.runtime.lastError || !res || !res.ok) {
      showFeedback(res?.message || "Không gửi được", true);
    } else {
      showFeedback("Đã gửi sang OpenAI TTS!");
    }
  });
});

btnReplay.addEventListener("click", () => {
  showFeedback("Đang phát lại...");
  chrome.runtime.sendMessage({ type: "REPLAY_AUDIO" }, (res) => {
    if (chrome.runtime.lastError || !res || !res.ok) {
      showFeedback(res?.message || "Không phát lại được", true);
    } else {
      showFeedback(res.message || "Đang phát lại!");
    }
  });
});

refreshStatus();
