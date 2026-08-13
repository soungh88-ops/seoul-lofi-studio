import { GEMINI_TAB_PATTERN, SITE_TAB_PATTERNS, STORAGE_KEYS } from "./shared/protocol.js";

let activeJobCache = null;

async function getActiveJob() {
  if (activeJobCache) return activeJobCache;
  const stored = await chrome.storage.local.get(STORAGE_KEYS.activeJob);
  activeJobCache = stored[STORAGE_KEYS.activeJob] || null;
  return activeJobCache;
}

async function setActiveJob(job) {
  activeJobCache = job;
  await chrome.storage.local.set({ [STORAGE_KEYS.activeJob]: job });
  return job;
}

function validLocalImportUrl(value) {
  try {
    const url = new URL(value);
    return ["localhost", "127.0.0.1"].includes(url.hostname) &&
      url.port === "8080" && url.pathname === "/api/gemini-music/import";
  } catch {
    return false;
  }
}

function validGeminiMediaUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && (
      url.hostname === "gemini.google.com" ||
      url.hostname.endsWith(".googleusercontent.com") ||
      url.hostname.endsWith(".google.com")
    );
  } catch {
    return false;
  }
}

function sanitizeDownloadName(value) {
  return String(value || "Track_Unknown.mp3")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/[. ]+$/g, "")
    .slice(0, 160);
}

async function sendToSite(payload) {
  const tabs = await chrome.tabs.query({ url: SITE_TAB_PATTERNS });
  await Promise.allSettled(tabs.map((tab) => chrome.tabs.sendMessage(tab.id, {
    type: "LOFI_EXTENSION_EVENT",
    payload
  })));
}

async function updateStatus(status, message = "", extra = {}) {
  const current = await getActiveJob();
  if (!current) return;
  const next = { ...current, status, message, updatedAt: Date.now(), ...extra };
  await setActiveJob(next);
  await sendToSite({
    type: "JOB_STATUS",
    trackNum: next.trackNum,
    jobId: next.jobId,
    status,
    message,
    error: extra.error || ""
  });
}

async function ensureGeminiContentScript(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { type: "GEMINI_BRIDGE_PING" });
  } catch {
    await chrome.scripting.executeScript({ target: { tabId }, files: ["content/gemini.js"] });
  }
}

async function waitForTabComplete(tabId, timeoutMs = 30000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const tab = await chrome.tabs.get(tabId);
    if (tab.status === "complete") return tab;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("Gemini 화면을 여는 시간이 너무 오래 걸립니다.");
}

async function openGeminiTab() {
  const tabs = await chrome.tabs.query({ url: GEMINI_TAB_PATTERN });
  let tab = tabs.find((candidate) => candidate.active) || tabs[0];
  if (!tab) {
    tab = await chrome.tabs.create({ url: "https://gemini.google.com/app", active: true });
  } else {
    tab = await chrome.tabs.update(tab.id, { active: true });
    if (tab.windowId) await chrome.windows.update(tab.windowId, { focused: true });
  }
  await waitForTabComplete(tab.id);
  await ensureGeminiContentScript(tab.id);
  return tab;
}

async function startJob(job) {
  if (!job?.jobId || !job?.jobToken || !job?.trackNum || !job?.prompt || !job?.title) {
    throw new Error("사이트에서 받은 트랙 작업 정보가 불완전합니다.");
  }
  if (!validLocalImportUrl(job.importUrl)) {
    throw new Error("허용되지 않은 음악 가져오기 주소입니다.");
  }

  // A manual import can complete a track on the site while the extension still
  // remembers its old waiting/importing state. A newly reserved, explicit job
  // from the studio must replace that stale extension state so the next track
  // is not blocked.
  const current = await getActiveJob();
  if (current && current.jobId !== job.jobId) {
    await setActiveJob({
      ...current,
      status: "superseded",
      message: `트랙 ${String(job.trackNum).padStart(2, "0")} 새 작업으로 교체되었습니다.`,
      updatedAt: Date.now()
    });
  }

  const next = {
    ...job,
    targetFileName: sanitizeDownloadName(job.targetFileName),
    status: "opening_gemini",
    startedAt: Date.now(),
    updatedAt: Date.now(),
    imported: false
  };
  await setActiveJob(next);
  await updateStatus("opening_gemini", "Gemini 음악 생성 화면을 여는 중입니다.");
  const tab = await openGeminiTab();
  await chrome.tabs.sendMessage(tab.id, { type: "GEMINI_START_MUSIC_JOB", job: next });
  return { success: true, tabId: tab.id };
}

async function retryScan() {
  const job = await getActiveJob();
  if (!job) throw new Error("다시 검사할 음악 작업이 없습니다.");
  const tab = await openGeminiTab();
  await chrome.tabs.sendMessage(tab.id, { type: "GEMINI_RECHECK_MUSIC_JOB", job });
  return { success: true };
}

async function rememberDownload(downloadId) {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.downloadIds);
  const ids = Array.isArray(stored[STORAGE_KEYS.downloadIds]) ? stored[STORAGE_KEYS.downloadIds] : [];
  if (!ids.includes(downloadId)) ids.push(downloadId);
  await chrome.storage.local.set({ [STORAGE_KEYS.downloadIds]: ids });
}

async function downloadResult(url, fileNameOverride = "") {
  const job = await getActiveJob();
  if (!job || !url) throw new Error("다운로드할 음악 주소가 없습니다.");
  const projectFolder = String(job.projectId || "current_project").replace(/[^a-zA-Z0-9_-]/g, "_");
  const id = await chrome.downloads.download({
    url,
    filename: `Seoul_Lofi_Music/${projectFolder}/${sanitizeDownloadName(fileNameOverride || job.targetFileName)}`,
    conflictAction: "overwrite",
    saveAs: false
  });
  await rememberDownload(id);
  return id;
}

async function cleanupDownloads() {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.downloadIds);
  const ids = Array.isArray(stored[STORAGE_KEYS.downloadIds]) ? stored[STORAGE_KEYS.downloadIds] : [];
  let removed = 0;
  for (const id of ids) {
    try {
      await chrome.downloads.removeFile(id);
      removed += 1;
    } catch {
      // Missing files are already clean.
    }
    try {
      await chrome.downloads.erase({ id });
    } catch {
      // Download history cleanup is best-effort.
    }
  }
  await chrome.storage.local.set({ [STORAGE_KEYS.downloadIds]: [] });
  return { success: true, removed };
}

async function importRemoteResult({ url, duration }) {
  const job = await getActiveJob();
  if (!job || !validLocalImportUrl(job.importUrl)) throw new Error("활성 음악 작업이 없습니다.");
  if (!validGeminiMediaUrl(url)) throw new Error("원격으로 가져올 수 없는 음악 주소입니다.");
  await updateStatus("checking", "Gemini 음악 파일을 안전하게 내려받아 검사하고 있습니다.");

  const mediaResponse = await fetch(url, { credentials: "include", cache: "no-store" });
  if (!mediaResponse.ok) throw new Error(`Gemini 음악 다운로드 오류 (${mediaResponse.status})`);
  const blob = await mediaResponse.blob();
  if (blob.size < 32 * 1024) throw new Error("음악 파일이 너무 작아 손상된 결과로 판단했습니다.");
  if (blob.size > 150 * 1024 * 1024) throw new Error("음악 파일이 150MB 제한을 초과했습니다.");

  const form = new FormData();
  form.append("trackNum", String(job.trackNum));
  form.append("jobId", job.jobId);
  form.append("jobToken", job.jobToken);
  form.append("title", job.title);
  form.append("prompt", job.prompt);
  form.append("duration", String(duration));
  form.append("file", blob, job.targetFileName);

  await updateStatus("importing", `트랙 ${String(job.trackNum).padStart(2, "0")} 파일명을 변경해 사이트에 넣고 있습니다.`);
  const importResponse = await fetch(job.importUrl, {
    method: "POST",
    headers: { "X-Lofi-Job-Token": job.jobToken },
    body: form
  });
  const result = await importResponse.json().catch(() => ({}));
  if (!importResponse.ok || !result.success) throw new Error(result.error || `사이트 가져오기 오류 (${importResponse.status})`);

  const localDownloadUrl = new URL(result.track.url, job.importUrl).href;
  await downloadResult(localDownloadUrl, result.track.name);
  await setActiveJob({ ...job, status: "complete", imported: true, track: result.track, updatedAt: Date.now() });
  await sendToSite({ type: "IMPORT_COMPLETE", trackNum: job.trackNum, jobId: job.jobId, track: result.track });
  await sendToSite({ type: "JOB_STATUS", trackNum: job.trackNum, jobId: job.jobId, status: "complete", message: `${result.track.name} 저장과 트랙 고정 삽입이 완료되었습니다.`, error: "" });
  return { success: true, track: result.track };
}

function audioDownload(download) {
  return /\.(mp3|wav|m4a|aac|ogg|flac|webm)(\?|$)/i.test(`${download?.filename || ""} ${download?.url || ""}`);
}

async function importCompletedLocalDownload(job, download) {
  if (!download?.filename) throw new Error("완료된 다운로드 파일 경로가 없습니다.");
  const localImportUrl = new URL("/api/gemini-music/download-import", job.importUrl).href;
  const response = await fetch(localImportUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Lofi-Job-Token": job.jobToken },
    body: JSON.stringify({
      trackNum: job.trackNum,
      jobId: job.jobId,
      jobToken: job.jobToken,
      title: job.title,
      prompt: job.prompt,
      duration: Number(job.duration || job.expectedDuration || 180),
      downloadPath: download.filename
    })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.success) throw new Error(result.error || `로컬 다운로드 가져오기 오류 (${response.status})`);
  await rememberDownload(download.id);
  await setActiveJob({ ...job, status: "complete", imported: true, track: result.track, updatedAt: Date.now() });
  await sendToSite({ type: "IMPORT_COMPLETE", trackNum: job.trackNum, jobId: job.jobId, track: result.track });
  await sendToSite({ type: "JOB_STATUS", trackNum: job.trackNum, jobId: job.jobId, status: "complete", message: `${result.track.name} 자동 삽입이 완료되었습니다.`, error: "" });
  return result.track;
}

async function waitForNewAudioDownload(job, timeoutMs = 180000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const current = await getActiveJob();
    if (!current || current.jobId !== job.jobId) throw new Error("다른 트랙 작업이 시작되어 다운로드 감시를 종료했습니다.");
    if (current.imported) return { success: true, alreadyImported: true };
    const recoveryUrl = new URL("/api/gemini-music/download-recovery", current.importUrl).href;
    const response = await fetch(recoveryUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Lofi-Job-Token": current.jobToken },
      body: JSON.stringify({
        action: "recover",
        trackNum: current.trackNum,
        jobId: current.jobId,
        jobToken: current.jobToken,
        marker: current.downloadFolderMarker,
        duration: Number(current.duration || current.expectedDuration || 180)
      })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) throw new Error(result.error || `다운로드 폴더 감시 오류 (${response.status})`);
    if (result.complete) {
      if (result.track) {
        await setActiveJob({ ...current, status: "complete", imported: true, track: result.track, updatedAt: Date.now() });
        await sendToSite({ type: "IMPORT_COMPLETE", trackNum: current.trackNum, jobId: current.jobId, track: result.track });
        await sendToSite({ type: "JOB_STATUS", trackNum: current.trackNum, jobId: current.jobId, status: "complete", message: `${result.track.name} 자동 삽입이 완료되었습니다.`, error: "" });
      }
      return { success: true, track: result.track };
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error("3분 안에 새 MP3 다운로드 완료를 찾지 못했습니다.");
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    switch (message?.type) {
      case "LOFI_BRIDGE_PING": {
        const job = await getActiveJob();
        return { success: true, version: chrome.runtime.getManifest().version, activeJob: job };
      }
      case "LOFI_START_MUSIC_JOB":
        return startJob(message.job);
      case "LOFI_RECHECK_MUSIC_JOB":
        return retryScan();
      case "LOFI_RESET_MUSIC_BRIDGE": {
        const previous = await getActiveJob();
        activeJobCache = null;
        await chrome.storage.local.remove(STORAGE_KEYS.activeJob);
        const tabs = await chrome.tabs.query({ url: GEMINI_TAB_PATTERN });
        await Promise.allSettled(tabs.map((tab) => chrome.tabs.sendMessage(tab.id, { type: "GEMINI_STOP_ACTIVE_JOB" })));
        return { success: true, trackNum: previous?.trackNum || null };
      }
      case "LOFI_CLEANUP_DOWNLOADS":
        return cleanupDownloads();
      case "OPEN_GEMINI": {
        const tab = await openGeminiTab();
        return { success: true, tabId: tab.id };
      }
      case "GEMINI_JOB_STATUS":
        if ((await getActiveJob())?.jobId !== message.jobId) return { success: true, ignored: true };
        await updateStatus(message.status, message.message, { error: message.error || "" });
        return { success: true };
      case "GEMINI_IMPORT_COMPLETE": {
        const current = await getActiveJob();
        if (!current || current.jobId !== message.jobId) throw new Error("완료된 파일의 작업 ID가 일치하지 않습니다.");
        await setActiveJob({ ...current, status: "complete", imported: true, track: message.track, updatedAt: Date.now() });
        await sendToSite({ type: "IMPORT_COMPLETE", trackNum: current.trackNum, jobId: current.jobId, track: message.track });
        return { success: true };
      }
      case "GEMINI_DOWNLOAD_URL":
        return { success: true, downloadId: await downloadResult(message.url, message.fileName) };
      case "GEMINI_IMPORT_REMOTE":
        return importRemoteResult(message);
      case "GEMINI_PREPARE_PAGE_DOWNLOAD": {
        const current = await getActiveJob();
        if (current) {
          const recoveryUrl = new URL("/api/gemini-music/download-recovery", current.importUrl).href;
          const snapshotResponse = await fetch(recoveryUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-Lofi-Job-Token": current.jobToken },
            body: JSON.stringify({ action: "snapshot", trackNum: current.trackNum, jobId: current.jobId, jobToken: current.jobToken })
          });
          const snapshot = await snapshotResponse.json().catch(() => ({}));
          if (!snapshotResponse.ok || !snapshot.success) throw new Error(snapshot.error || "다운로드 폴더 감시를 시작하지 못했습니다.");
          await setActiveJob({
            ...current,
            expectingPageDownloadUntil: Date.now() + 180000,
            downloadFolderMarker: snapshot.marker,
            duration: message.duration || current.duration
          });
        }
        return { success: true };
      }
      case "GEMINI_WAIT_FOR_PAGE_DOWNLOAD": {
        const current = await getActiveJob();
        if (!current || current.jobId !== message.jobId) throw new Error("다운로드를 기다릴 활성 트랙이 없습니다.");
        return waitForNewAudioDownload(current);
      }
      case "GEMINI_JOB_ERROR":
        if ((await getActiveJob())?.jobId !== message.jobId) return { success: true, ignored: true };
        await updateStatus("error", message.error || "음악 생성 중 오류가 발생했습니다.", { error: message.error || "" });
        return { success: true };
      default:
        return { success: false, error: "Unknown message" };
    }
  })().then(sendResponse).catch((error) => sendResponse({ success: false, error: error.message }));
  return true;
});

chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
  (async () => {
    const job = await getActiveJob();
    const isExpected = job && job.expectingPageDownloadUntil > Date.now();
    const fromGemini = /gemini\.google\.com|googleusercontent\.com|^blob:https:\/\/gemini\.google\.com/i.test(`${item.url} ${item.referrer || ""}`);
    const looksLikeAudio = /\.(mp3|wav|m4a|aac|ogg|flac|webm)(\?|$)/i.test(`${item.filename || ""} ${item.url || ""}`);
    if (!isExpected || (!fromGemini && !looksLikeAudio)) {
      suggest();
      return;
    }
    const projectFolder = String(job.projectId || "current_project").replace(/[^a-zA-Z0-9_-]/g, "_");
    suggest({
      filename: `Seoul_Lofi_Music/${projectFolder}/${sanitizeDownloadName(job.targetFileName)}`,
      conflictAction: "overwrite"
    });
    await rememberDownload(item.id);
    await setActiveJob({
      ...job,
      pageDownloadId: item.id,
      pageDownloadStartedAt: Date.now(),
      pageDownloadImporting: false
    });
  })().catch(() => suggest());
  return true;
});

chrome.downloads.onChanged.addListener((delta) => {
  if (delta.state?.current !== "complete") return;
  (async () => {
    const job = await getActiveJob();
    if (!job || job.pageDownloadImporting || job.imported) return;

    const [download] = await chrome.downloads.search({ id: delta.id });
    if (!download) throw new Error("완료된 Gemini 다운로드 정보를 찾지 못했습니다.");
    const ignoredIds = new Set(job.downloadIdsBeforeClick || []);
    const isTrackedDownload = job.pageDownloadId === delta.id ||
      (job.expectingPageDownloadUntil > Date.now() && !ignoredIds.has(delta.id) && audioDownload(download));
    if (!isTrackedDownload) return;
    await setActiveJob({ ...job, pageDownloadId: delta.id, pageDownloadImporting: true, updatedAt: Date.now() });
    if (download.filename) {
      await importCompletedLocalDownload(job, download);
      return;
    }
    const mediaUrl = download.finalUrl || download.url;
    if (!validGeminiMediaUrl(mediaUrl)) {
      throw new Error("다운로드는 완료됐지만 Gemini의 최종 음악 주소를 읽지 못했습니다. 다운로드된 파일을 해당 트랙의 ‘파일 꽂기’로 넣어 주세요.");
    }

    await importRemoteResult({
      url: mediaUrl,
      duration: Number(job.duration || job.expectedDuration || 180)
    });
  })().catch(async (error) => {
    const current = await getActiveJob();
    if (!current || current.imported || current.status === "complete") return;
    await updateStatus("error", error.message, { error: error.message });
  });
});
