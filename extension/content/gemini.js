(() => {
  if (globalThis.__SEOUL_LOFI_GEMINI_MUSIC__) return;
  globalThis.__SEOUL_LOFI_GEMINI_MUSIC__ = true;

  let runningJobId = null;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function visible(element) {
    if (!element) return false;
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
  }

  function labelOf(element) {
    return `${element.getAttribute("aria-label") || ""} ${element.getAttribute("data-tooltip") || ""} ${element.textContent || ""}`
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  function interactiveElements() {
    return [...document.querySelectorAll("button, [role='button'], [role='menuitem'], [role='option']")].filter(visible);
  }

  function findInteractive(labels, { exact = false } = {}) {
    const normalized = labels.map((item) => item.toLowerCase());
    return interactiveElements().find((element) => {
      const label = labelOf(element);
      return normalized.some((needle) => exact ? label === needle : label.includes(needle));
    });
  }

  function clickElement(element) {
    element.scrollIntoView({ block: "center", inline: "center" });
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
      element.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
    }
  }

  async function status(statusName, message, error = "") {
    await chrome.runtime.sendMessage({ type: "GEMINI_JOB_STATUS", jobId: runningJobId, status: statusName, message, error });
  }

  function composer() {
    const selectors = [
      "rich-textarea .ql-editor[contenteditable='true']",
      "div[contenteditable='true'][role='textbox']",
      "textarea[placeholder]",
      "textarea"
    ];
    for (const selector of selectors) {
      const candidate = [...document.querySelectorAll(selector)].find(visible);
      if (candidate) return candidate;
    }
    return null;
  }

  async function waitForComposer(timeoutMs = 5 * 60 * 1000) {
    const startedAt = Date.now();
    let announcedLogin = false;
    while (Date.now() - startedAt < timeoutMs) {
      const input = composer();
      if (input) return input;
      if (!announcedLogin) {
        announcedLogin = true;
        await status("waiting_login", "Gemini 로그인이 필요합니다. 이 화면에서 로그인하면 자동으로 계속됩니다.");
      }
      await sleep(1500);
    }
    throw new Error("Gemini 입력창을 찾지 못했습니다. 로그인 상태와 화면을 확인해 주세요.");
  }

  async function startNewChat() {
    const button = findInteractive(["새 채팅", "new chat", "새 대화"]);
    if (button) {
      clickElement(button);
      await sleep(1200);
    }
  }

  function musicToolActive() {
    const input = composer();
    if (!input) return false;
    let region = input;
    for (let depth = 0; depth < 6 && region?.parentElement; depth += 1) {
      region = region.parentElement;
      const marker = [...region.querySelectorAll("button, [role='button'], [aria-pressed], [data-state], mat-chip, [class*='chip'], span, div")]
        .filter(visible)
        .find((element) => {
          const label = labelOf(element);
          const rect = element.getBoundingClientRect();
          const compactChip = rect.width <= 180 && rect.height <= 80;
          return compactChip && (label === "음악" || label === "music" || label === "🎵 음악" ||
            label.includes("음악 삭제") || label.includes("remove music"));
        });
      if (marker) return true;
    }
    return interactiveElements().some((element) => {
      const label = labelOf(element);
      const selected = element.getAttribute("aria-pressed") === "true" ||
        element.getAttribute("aria-selected") === "true" ||
        ["active", "checked", "on"].includes(element.getAttribute("data-state"));
      return selected && (label.includes("음악") || label.includes("music"));
    });
  }

  async function selectMusicTool() {
    await status("selecting_music", "Gemini 음악 만들기 도구를 확인하고 있습니다.");
    if (musicToolActive()) return;
    const musicLabels = ["음악 만들기", "음악 생성", "create music", "generate music"];
    let musicButton = findInteractive(musicLabels, { exact: true }) || findInteractive(musicLabels);
    if (!musicButton) {
      const toolsButton = findInteractive(["도구", "tools", "만들기", "create"]);
      if (toolsButton) {
        clickElement(toolsButton);
        await sleep(900);
        musicButton = findInteractive([...musicLabels, "음악", "music"], { exact: true }) || findInteractive(musicLabels);
      }
    }
    if (!musicButton) {
      throw new Error("이 Gemini 계정에서 ‘음악 만들기’ 도구를 찾지 못했습니다. 계정·지역·요금제에서 음악 기능이 보이는지 확인해 주세요.");
    }
    clickElement(musicButton);
    const startedAt = Date.now();
    while (Date.now() - startedAt < 8000) {
      if (musicToolActive()) return;
      await sleep(300);
    }
    throw new Error("‘음악 만들기’ 도구를 눌렀지만 음악 모드가 활성화되지 않았습니다. 일반 채팅으로는 프롬프트를 보내지 않았습니다.");
  }

  function replaceComposerText(input, text) {
    input.focus();
    if (input instanceof HTMLTextAreaElement || input instanceof HTMLInputElement) {
      const prototype = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(prototype, "value").set.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(input);
    selection.removeAllRanges();
    selection.addRange(range);
    document.execCommand("insertText", false, text);
    input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
  }

  async function sendPrompt(input, prompt) {
    if (!musicToolActive()) throw new Error("음악 모드가 꺼져 있어 프롬프트 전송을 중단했습니다.");
    replaceComposerText(input, prompt);
    await sleep(500);
    const sendButton = findInteractive(["보내기", "send message", "send"]);
    if (sendButton && !sendButton.disabled) {
      clickElement(sendButton);
    } else {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true }));
      input.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", code: "Enter", bubbles: true }));
    }
    const startedAt = Date.now();
    while (Date.now() - startedAt < 8000) {
      const remainingText = String(composer()?.textContent || composer()?.value || "").trim();
      if (!remainingText || generatingNow()) return;
      await sleep(300);
    }
    throw new Error("음악 프롬프트가 입력창에만 남고 전송되지 않았습니다. 일반 답변 생성을 막기 위해 작업을 중단했습니다.");
  }

  function mediaCandidates() {
    const urls = [];
    for (const audio of document.querySelectorAll("audio")) {
      const url = audio.currentSrc || audio.src || audio.querySelector("source")?.src;
      if (url) urls.push({ url, element: audio });
    }
    for (const anchor of document.querySelectorAll("a[href]")) {
      const href = anchor.href;
      if (/\.(mp3|wav|m4a|aac|ogg|flac|webm)(\?|$)/i.test(href) || anchor.hasAttribute("download")) {
        urls.push({ url: href, element: anchor });
      }
    }
    return urls;
  }

  function downloadButtons() {
    return interactiveElements().filter((element) => /다운로드|download/.test(labelOf(element)));
  }

  async function chooseMp3DownloadOption(timeoutMs = 7000) {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      const candidates = [...document.querySelectorAll(
        "button, [role='button'], [role='menuitem'], [role='option'], li, mat-option, [data-test-id]"
      )].filter(visible);
      const mp3Option = candidates
        .filter((element) => {
          const label = labelOf(element);
          return label.includes("mp3 트랙") || label.includes("mp3 track") ||
            label.includes("오디오만") || label.includes("audio only");
        })
        .sort((left, right) => {
          const leftLabel = labelOf(left);
          const rightLabel = labelOf(right);
          const leftScore = (leftLabel.includes("mp3") ? 0 : 1_000_000) + left.getBoundingClientRect().width * left.getBoundingClientRect().height;
          const rightScore = (rightLabel.includes("mp3") ? 0 : 1_000_000) + right.getBoundingClientRect().width * right.getBoundingClientRect().height;
          return leftScore - rightScore;
        })[0];
      if (mp3Option) {
        clickElement(mp3Option);
        return true;
      }
      await sleep(250);
    }
    return false;
  }

  function generatingNow() {
    return Boolean(findInteractive(["생성 중지", "stop generating", "응답 중지", "stop response"]));
  }

  async function stopActiveGeneration() {
    const stopButton = findInteractive(["생성 중지", "stop generating", "응답 중지", "stop response"]);
    if (!stopButton) return;
    await status("generating", "기존 Gemini 생성을 중지하고 같은 트랙을 다시 준비합니다.");
    clickElement(stopButton);
    const startedAt = Date.now();
    while (generatingNow() && Date.now() - startedAt < 15000) {
      await sleep(500);
    }
    if (generatingNow()) throw new Error("기존 Gemini 생성을 중지하지 못했습니다. 잠시 후 복구 버튼을 다시 눌러 주세요.");
    await sleep(1000);
  }

  function visibleGenerationError() {
    const text = document.body.innerText.toLowerCase();
    const patterns = [
      "음악을 생성할 수 없습니다",
      "문제가 발생했습니다",
      "잠시 후 다시 시도",
      "couldn't generate",
      "unable to generate",
      "something went wrong",
      "try again later",
      "rate limit"
    ];
    return patterns.find((pattern) => text.includes(pattern)) || "";
  }

  function generationRetryButton() {
    return findInteractive([
      "다시 만들기",
      "다시 시도",
      "재생성",
      "응답 다시 생성",
      "try again",
      "retry",
      "regenerate"
    ]);
  }

  async function audioDuration(blob) {
    const url = URL.createObjectURL(blob);
    try {
      return await new Promise((resolve, reject) => {
        const audio = new Audio();
        const timer = setTimeout(() => reject(new Error("음악 재생 정보를 읽는 시간이 초과되었습니다.")), 15000);
        audio.preload = "metadata";
        audio.onloadedmetadata = () => {
          clearTimeout(timer);
          resolve(Number(audio.duration));
        };
        audio.onerror = () => {
          clearTimeout(timer);
          reject(new Error("다운로드 결과를 오디오로 재생할 수 없습니다."));
        };
        audio.src = url;
      });
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function fetchAudio(candidate) {
    const response = await fetch(candidate.url, { credentials: "include" });
    if (!response.ok) throw new Error(`음악 다운로드 응답 오류 (${response.status})`);
    const blob = await response.blob();
    if (blob.size < 32 * 1024) throw new Error("생성된 음악 파일이 너무 작아 손상된 것으로 판단했습니다.");
    const duration = await audioDuration(blob);
    if (!Number.isFinite(duration) || duration < 5 || duration > 1200) {
      throw new Error("생성된 음악의 재생 시간이 비정상입니다.");
    }
    return { blob, duration };
  }

  async function importAudio(job, blob, duration) {
    await status("importing", `트랙 ${String(job.trackNum).padStart(2, "0")} 파일명을 변경해 사이트에 넣고 있습니다.`);
    const form = new FormData();
    form.append("trackNum", String(job.trackNum));
    form.append("jobId", job.jobId);
    form.append("jobToken", job.jobToken);
    form.append("title", job.title);
    form.append("prompt", job.prompt);
    form.append("duration", String(duration));
    form.append("file", new File([blob], job.targetFileName, { type: blob.type || "audio/mpeg" }));
    const response = await fetch(job.importUrl, {
      method: "POST",
      headers: { "X-Lofi-Job-Token": job.jobToken },
      body: form
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) throw new Error(result.error || `사이트 가져오기 오류 (${response.status})`);

    const localDownloadUrl = new URL(result.track.url, job.importUrl).href;
    await chrome.runtime.sendMessage({ type: "GEMINI_DOWNLOAD_URL", url: localDownloadUrl, fileName: result.track.name });
    await chrome.runtime.sendMessage({ type: "GEMINI_IMPORT_COMPLETE", jobId: job.jobId, track: result.track });
    await status("complete", `${job.targetFileName} 저장과 트랙 고정 삽입이 완료되었습니다.`);
  }

  async function importCandidate(job, candidate) {
    const elementDuration = Number(candidate.element?.duration || candidate.element?.closest?.("audio")?.duration || 0);
    if (/^https:\/\//i.test(candidate.url) && Number.isFinite(elementDuration) && elementDuration >= 5) {
      const remoteResult = await chrome.runtime.sendMessage({
        type: "GEMINI_IMPORT_REMOTE",
        url: candidate.url,
        duration: elementDuration
      });
      if (remoteResult?.success) return;
      if (!/^blob:/i.test(candidate.url)) {
        throw new Error(remoteResult?.error || "확장 프로그램이 Gemini 음악을 가져오지 못했습니다.");
      }
    }

    await status("checking", "생성된 음악의 파일 크기와 재생 시간을 검사하고 있습니다.");
    const { blob, duration } = await fetchAudio(candidate);
    await importAudio(job, blob, duration);
  }

  async function monitorResult(job, baselineUrls, baselineDownloadCount) {
    await status("generating", "Gemini가 음악을 생성하고 있습니다. 이 탭을 닫지 마세요.");
    const startedAt = Date.now();
    let automaticRetryCount = 0;
    let stableCandidate = null;
    let stableSince = 0;
    while (Date.now() - startedAt < 12 * 60 * 1000) {
      if (runningJobId !== job.jobId) throw new Error("새 작업이 시작되어 이전 검사를 중단했습니다.");
      const candidates = mediaCandidates().filter((item) => !baselineUrls.has(item.url));
      const candidate = candidates[candidates.length - 1];
      if (candidate) {
        if (stableCandidate?.url !== candidate.url) {
          stableCandidate = candidate;
          stableSince = Date.now();
        }
        if (!generatingNow() && Date.now() - stableSince > 2500) {
          await importCandidate(job, candidate);
          return;
        }
      }

      const buttons = downloadButtons();
      if (!generatingNow() && buttons.length > baselineDownloadCount && !candidate) {
        await chrome.runtime.sendMessage({ type: "GEMINI_PREPARE_PAGE_DOWNLOAD", duration: job.expectedDuration || 180 });
        clickElement(buttons[buttons.length - 1]);
        const selectedMp3 = await chooseMp3DownloadOption();
        if (!selectedMp3) {
          throw new Error("Gemini 다운로드 메뉴에서 ‘오디오만 / MP3 트랙’을 찾지 못했습니다. 메뉴가 열린 화면을 보내 주세요.");
        }
        await status("importing", "MP3 트랙을 선택했습니다. 다운로드 완료 후 파일명을 바꾸고 현재 트랙에 자동으로 넣습니다.");
        const downloadResult = await chrome.runtime.sendMessage({ type: "GEMINI_WAIT_FOR_PAGE_DOWNLOAD", jobId: job.jobId });
        if (!downloadResult?.success) throw new Error(downloadResult?.error || "다운로드 완료 파일을 자동으로 가져오지 못했습니다.");
        return;
      }

      const pageError = visibleGenerationError();
      if (pageError && !generatingNow() && Date.now() - startedAt > 8000) {
        const retryButton = generationRetryButton();
        if (retryButton && automaticRetryCount < 2) {
          automaticRetryCount += 1;
          await status(
            "generating",
            `Gemini 생성 오류를 확인했습니다. ‘다시 만들기’를 자동으로 누릅니다 (${automaticRetryCount}/2).`
          );
          clickElement(retryButton);
          stableCandidate = null;
          stableSince = 0;
          await sleep(4000);
          continue;
        }
        throw new Error(`Gemini 생성 오류가 감지되었습니다: ${pageError}`);
      }
      await sleep(1800);
    }
    throw new Error("12분 동안 음악 완료 결과를 찾지 못했습니다. Gemini 화면의 오류를 확인한 뒤 재생성해 주세요.");
  }

  async function runJob(job, scanOnly = false) {
    runningJobId = job.jobId;
    try {
      const baselineUrls = scanOnly ? new Set() : new Set(mediaCandidates().map((item) => item.url));
      const baselineDownloadCount = scanOnly ? 0 : downloadButtons().length;
      if (!scanOnly) {
        await waitForComposer();
        await stopActiveGeneration();
        await startNewChat();
        await waitForComposer();
        await selectMusicTool();
        const input = await waitForComposer();
        await sendPrompt(input, job.prompt);
      }
      await monitorResult(job, baselineUrls, baselineDownloadCount);
    } catch (error) {
      if (runningJobId !== job.jobId) return;
      await chrome.runtime.sendMessage({ type: "GEMINI_JOB_ERROR", jobId: job.jobId, error: error.message });
    }
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "GEMINI_BRIDGE_PING") {
      sendResponse({ success: true });
      return;
    }
    if (message?.type === "GEMINI_START_MUSIC_JOB") {
      runJob(message.job, false);
      sendResponse({ success: true });
      return;
    }
    if (message?.type === "GEMINI_RECHECK_MUSIC_JOB") {
      runJob(message.job, true);
      sendResponse({ success: true });
      return;
    }
    if (message?.type === "GEMINI_STOP_ACTIVE_JOB") {
      runningJobId = null;
      const stopButton = findInteractive(["생성 중지", "stop generating", "응답 중지", "stop response"]);
      if (stopButton) clickElement(stopButton);
      sendResponse({ success: true });
    }
  });
})();
