const statusElement = document.querySelector("#status");
const jobElement = document.querySelector("#job");

async function refresh() {
  const response = await chrome.runtime.sendMessage({ type: "LOFI_BRIDGE_PING" });
  statusElement.textContent = response?.success ? `확장 프로그램 연결됨 · v${response.version}` : "연결 오류";
  if (response?.activeJob) {
    const job = response.activeJob;
    jobElement.textContent = `트랙 ${String(job.trackNum).padStart(2, "0")} · ${job.status}\n${job.targetFileName}`;
    jobElement.style.whiteSpace = "pre-line";
  }
}

document.querySelector("#open").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "OPEN_GEMINI" });
  window.close();
});

document.querySelector("#clean").addEventListener("click", async () => {
  if (!confirm("이 확장 프로그램이 기록한 음악 다운로드 파일을 삭제할까요?")) return;
  const response = await chrome.runtime.sendMessage({ type: "LOFI_CLEANUP_DOWNLOADS" });
  statusElement.textContent = response?.success ? `${response.removed}개 파일을 정리했습니다.` : response?.error || "정리 실패";
});

refresh().catch((error) => { statusElement.textContent = error.message; });
