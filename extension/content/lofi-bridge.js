(() => {
  if (globalThis.__SEOUL_LOFI_SITE_BRIDGE__) return;
  globalThis.__SEOUL_LOFI_SITE_BRIDGE__ = true;

  const SITE_SOURCE = "seoul-lofi-studio";
  const EXTENSION_SOURCE = "seoul-lofi-gemini-extension";

  function post(payload) {
    window.postMessage({ source: EXTENSION_SOURCE, ...payload }, window.location.origin);
  }

  async function relay(message, responseType, requestId = "") {
    try {
      const response = await chrome.runtime.sendMessage(message);
      post({ type: responseType, requestId, response });
      if (!response?.success && response?.error) {
        post({ type: "BRIDGE_ERROR", error: response.error });
      }
    } catch (error) {
      post({ type: "BRIDGE_ERROR", error: error.message });
    }
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window || event.data?.source !== SITE_SOURCE) return;
    const data = event.data;
    if (data.type === "PING") relay({ type: "LOFI_BRIDGE_PING" }, "BRIDGE_READY", data.requestId);
    if (data.type === "START_MUSIC_JOB") relay({ type: "LOFI_START_MUSIC_JOB", job: data.job }, "JOB_ACCEPTED", data.requestId);
    if (data.type === "RECHECK_MUSIC_JOB") relay({ type: "LOFI_RECHECK_MUSIC_JOB" }, "RECHECK_ACCEPTED");
    if (data.type === "RESET_MUSIC_BRIDGE") relay({ type: "LOFI_RESET_MUSIC_BRIDGE" }, "BRIDGE_RESET");
    if (data.type === "CLEANUP_DOWNLOADS") relay({ type: "LOFI_CLEANUP_DOWNLOADS" }, "DOWNLOADS_CLEANED");
  });

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === "LOFI_EXTENSION_EVENT") post(message.payload);
  });

  post({ type: "CONTENT_BRIDGE_LOADED" });
})();
