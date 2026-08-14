import crypto from "crypto";
import fs from "fs";
import path from "path";

const OUTPUT_DIR = path.join(process.cwd(), "output");
const AUDIO_DIR = path.join(process.cwd(), "public", "audio");
const GEMINI_AUDIO_DIR = path.join(AUDIO_DIR, "gemini-music");
const PROJECT_PATH = path.join(OUTPUT_DIR, "gemini_music_project.json");
const TRACKS_PATH = path.join(OUTPUT_DIR, "custom_tracks_manifest.json");

const ACTIVE_JOB_STATUSES = new Set([
  "queued",
  "opening_gemini",
  "waiting_login",
  "selecting_music",
  "generating",
  "checking",
  "importing"
]);

function ensureDirectories() {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  fs.mkdirSync(AUDIO_DIR, { recursive: true });
  fs.mkdirSync(GEMINI_AUDIO_DIR, { recursive: true });
}
function readJson(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJson(filePath, value) {
  ensureDirectories();
  const temporaryPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(temporaryPath, JSON.stringify(value, null, 2), "utf8");
  fs.renameSync(temporaryPath, filePath);
}

function newProject() {
  const now = new Date().toISOString();
  return {
    id: `music_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`,
    createdAt: now,
    updatedAt: now,
    jobs: {}
  };
}

export function normalizeTrackNumber(value) {
  const trackNumber = Number.parseInt(String(value), 10);
  if (!Number.isInteger(trackNumber) || trackNumber < 1 || trackNumber > 20) {
    throw new Error("트랙 번호는 1부터 20까지만 사용할 수 있습니다.");
  }
  return trackNumber;
}

export function sanitizeTrackTitle(value) {
  const withoutTrackPrefix = String(value || "Untitled")
    .normalize("NFKC")
    .replace(/^\s*(?:track|트랙)\s*0*\d+\s*[:_\-–—]?\s*/i, "")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ")
    .replace(/[. ]+$/g, "")
    .trim();

  return (withoutTrackPrefix || "Untitled")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .slice(0, 80);
}

export function extensionForAudio(name, mimeType = "") {
  const mime = String(mimeType).toLowerCase().split(";")[0];
  const byMime = {
    "audio/mpeg": "mp3",
    "audio/mp3": "mp3",
    "audio/wav": "wav",
    "audio/x-wav": "wav",
    "audio/mp4": "m4a",
    "audio/x-m4a": "m4a",
    "audio/aac": "aac",
    "audio/ogg": "ogg",
    "audio/flac": "flac",
    "audio/webm": "webm"
  };
  if (byMime[mime]) return byMime[mime];

  const match = String(name || "").match(/\.([a-z0-9]{2,5})$/i);
  const candidate = match?.[1]?.toLowerCase();
  return ["mp3", "wav", "m4a", "aac", "ogg", "flac", "webm"].includes(candidate)
    ? candidate
    : "mp3";
}

export function buildTrackFileName(trackNumber, title, extension = "mp3") {
  const number = String(normalizeTrackNumber(trackNumber)).padStart(2, "0");
  const safeTitle = sanitizeTrackTitle(title);
  const safeExtension = extensionForAudio(`file.${extension}`);
  return `Track_${number}_${safeTitle}.${safeExtension}`;
}

export function readMusicProject() {
  ensureDirectories();
  const existing = readJson(PROJECT_PATH, null);
  if (existing?.id && existing?.jobs) return existing;
  const project = newProject();
  writeJson(PROJECT_PATH, project);
  return project;
}

export function readTrackManifest() {
  ensureDirectories();
  return readJson(TRACKS_PATH, {});
}

export function writeTrackManifest(tracks) {
  writeJson(TRACKS_PATH, tracks);
}

export function publicProject(project = readMusicProject()) {
  const jobs = Object.fromEntries(
    Object.entries(project.jobs || {}).map(([trackNumber, job]) => {
      const safeJob = { ...job };
      delete safeJob.jobToken;
      return [trackNumber, safeJob];
    })
  );

  const tracks = readTrackManifest();
  const totalBytes = Object.values(tracks).reduce((sum, track) => sum + (Number(track.size) || 0), 0);
  return { ...project, jobs, trackCount: Object.keys(tracks).length, totalBytes };
}

export function reserveMusicJob({ trackNum, jobId, jobToken, title, titleKo, prompt, targetFileName }) {
  const trackNumber = normalizeTrackNumber(trackNum);
  if (!jobId || !jobToken || !String(title || "").trim() || !String(prompt || "").trim()) {
    throw new Error("작업 ID, 보안 토큰, 곡 제목, 프롬프트가 모두 필요합니다.");
  }

  const project = readMusicProject();
  // Starting another track supersedes every stuck browser job. Keep each
  // locked title and prompt, but never let stale jobs block a later track.
  Object.values(project.jobs || {})
    .filter((job) => ACTIVE_JOB_STATUSES.has(job.status))
    .filter((job) => job.jobId !== jobId && job.trackNum !== trackNumber)
    .forEach((job) => {
      job.status = "skipped";
      job.error = `트랙 ${String(trackNumber).padStart(2, "0")} 작업을 시작하여 이전 진행 상태만 종료했습니다.`;
      job.updatedAt = new Date().toISOString();
    });

  const previous = project.jobs[String(trackNumber)];
  if (previous && (previous.title !== title || previous.prompt !== prompt)) {
    const error = new Error("이미 잠긴 트랙의 제목이나 프롬프트는 변경할 수 없습니다.");
    error.status = 409;
    throw error;
  }

  const now = new Date().toISOString();
  project.jobs[String(trackNumber)] = {
    trackNum: trackNumber,
    jobId: String(jobId),
    jobToken: String(jobToken),
    title: String(title).trim(),
    titleKo: String(titleKo || previous?.titleKo || "").trim(),
    prompt: String(prompt).trim(),
    targetFileName: String(targetFileName || buildTrackFileName(trackNumber, title)),
    status: "queued",
    locked: true,
    error: "",
    attempt: (previous?.attempt || 0) + 1,
    createdAt: previous?.createdAt || now,
    updatedAt: now
  };
  project.updatedAt = now;
  writeJson(PROJECT_PATH, project);
  return project.jobs[String(trackNumber)];
}

export function updateMusicJob({ trackNum, jobId, jobToken, status, error = "" }) {
  const trackNumber = normalizeTrackNumber(trackNum);
  const project = readMusicProject();
  const job = project.jobs[String(trackNumber)];
  if (!job || job.jobId !== jobId || (jobToken && job.jobToken !== jobToken)) {
    const mismatch = new Error("트랙과 Gemini 작업 정보가 일치하지 않습니다.");
    mismatch.status = 409;
    throw mismatch;
  }

  if (["skipped", "complete"].includes(job.status) && ACTIVE_JOB_STATUSES.has(status)) {
    return job;
  }

  job.status = String(status || job.status);
  job.error = String(error || "").slice(0, 1000);
  job.updatedAt = new Date().toISOString();
  project.updatedAt = job.updatedAt;
  writeJson(PROJECT_PATH, project);
  return job;
}

export function resetActiveMusicJob() {
  const project = readMusicProject();
  const activeJobs = Object.values(project.jobs || {}).filter((job) => ACTIVE_JOB_STATUSES.has(job.status));
  if (activeJobs.length > 0) {
    const updatedAt = new Date().toISOString();
    activeJobs.forEach((job) => {
      job.status = "skipped";
      job.error = "사용자가 브리지만 초기화했습니다. 제목·프롬프트·완성 파일은 유지됩니다.";
      job.updatedAt = updatedAt;
    });
    project.updatedAt = updatedAt;
    writeJson(PROJECT_PATH, project);
  }
  return { project, trackNum: activeJobs[0]?.trackNum || null, trackNums: activeJobs.map((job) => job.trackNum) };
}

export function unlockMusicTrack(trackNum) {
  const trackNumber = normalizeTrackNumber(trackNum);
  const project = readMusicProject();
  const job = project.jobs[String(trackNumber)];
  if (!job) return { project, unlocked: false };
  if (ACTIVE_JOB_STATUSES.has(job.status)) {
    const error = new Error("진행 중인 트랙은 브리지 초기화 후 잠금을 풀어 주세요.");
    error.status = 409;
    throw error;
  }
  delete project.jobs[String(trackNumber)];
  project.updatedAt = new Date().toISOString();
  writeJson(PROJECT_PATH, project);
  return { project, unlocked: true };
}

function resolveInside(root, relativePath) {
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(root, relativePath);
  if (resolved !== resolvedRoot && !resolved.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new Error("허용되지 않은 파일 경로입니다.");
  }
  return resolved;
}

function removeTrackedAudioFile(track) {
  if (!track?.fileName) return;
  try {
    const filePath = resolveInside(AUDIO_DIR, track.fileName);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // A malformed legacy entry must never expand cleanup outside public/audio.
  }
}

export function saveImportedMusic({ trackNum, jobId, jobToken, title, prompt, originalName, mimeType, duration, buffer }) {
  const trackNumber = normalizeTrackNumber(trackNum);
  const project = readMusicProject();
  const job = project.jobs[String(trackNumber)];
  if (!job || job.jobId !== jobId || job.jobToken !== jobToken) {
    const mismatch = new Error("잘못된 작업 파일입니다. 지정 트랙에 넣지 않았습니다.");
    mismatch.status = 409;
    throw mismatch;
  }
  if (job.title !== title || job.prompt !== prompt) {
    const mismatch = new Error("잠긴 제목 또는 프롬프트와 파일 정보가 일치하지 않습니다.");
    mismatch.status = 409;
    throw mismatch;
  }

  const extension = extensionForAudio(originalName, mimeType);
  const fileName = buildTrackFileName(trackNumber, title, extension);
  const projectRelativeDir = path.join("gemini-music", project.id);
  const relativeFilePath = path.join(projectRelativeDir, fileName).replace(/\\/g, "/");
  const targetDir = resolveInside(AUDIO_DIR, projectRelativeDir);
  const targetPath = resolveInside(AUDIO_DIR, relativeFilePath);
  fs.mkdirSync(targetDir, { recursive: true });

  const tracks = readTrackManifest();
  removeTrackedAudioFile(tracks[String(trackNumber)]);
  fs.writeFileSync(targetPath, buffer);

  const now = new Date().toISOString();
  const track = {
    name: fileName,
    fileName: relativeFilePath,
    url: `/audio/${relativeFilePath.split("/").map(encodeURIComponent).join("/")}`,
    duration: Number(duration) || 0,
    size: buffer.length,
    source: "gemini-extension",
    projectId: project.id,
    jobId,
    trackNum: trackNumber,
    title,
    prompt,
    savedAt: now
  };
  tracks[String(trackNumber)] = track;
  writeTrackManifest(tracks);

  job.status = "complete";
  job.error = "";
  job.fileName = fileName;
  job.url = track.url;
  job.duration = track.duration;
  job.size = track.size;
  job.updatedAt = now;
  project.updatedAt = now;
  writeJson(PROJECT_PATH, project);
  return track;
}

export function resetMusicProject() {
  const tracks = readTrackManifest();
  Object.values(tracks).forEach(removeTrackedAudioFile);
  writeTrackManifest({});

  const previous = readMusicProject();
  if (previous?.id) {
    const projectDirectory = resolveInside(GEMINI_AUDIO_DIR, previous.id);
    if (fs.existsSync(projectDirectory)) fs.rmSync(projectDirectory, { recursive: true, force: true });
  }

  const project = newProject();
  writeJson(PROJECT_PATH, project);
  return { previousProjectId: previous.id, project };
}
