import fs from "fs";
import os from "os";
import path from "path";
import { NextResponse } from "next/server";
import { readMusicProject, saveImportedMusic } from "../../../../utils/gemini-music-server";

export const runtime = "nodejs";

const AUDIO_PATTERN = /\.(mp3|wav|m4a|aac|ogg|flac|webm)$/i;

function json(body, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function verifiedJob(body, request) {
  const trackNum = String(Number(body.trackNum));
  const jobToken = String(body.jobToken || request.headers.get("x-lofi-job-token") || "");
  const job = readMusicProject().jobs?.[trackNum];
  if (!job || job.jobId !== body.jobId || job.jobToken !== jobToken) {
    const error = new Error("현재 다운로드 작업 정보가 일치하지 않습니다.");
    error.status = 409;
    throw error;
  }
  return { job, jobToken };
}

function latestAudioAfter(marker) {
  const downloadsRoot = path.join(os.homedir(), "Downloads");
  return fs.readdirSync(downloadsRoot, { withFileTypes: true })
    .filter((entry) => entry.isFile() && AUDIO_PATTERN.test(entry.name))
    .map((entry) => {
      const filePath = path.join(downloadsRoot, entry.name);
      return { filePath, name: entry.name, ...fs.statSync(filePath) };
    })
    .filter((file) => file.mtimeMs > marker && file.size >= 32 * 1024 && Date.now() - file.mtimeMs >= 1500)
    .sort((left, right) => right.mtimeMs - left.mtimeMs)[0] || null;
}

export async function POST(request) {
  try {
    const body = await request.json();
    const { job, jobToken } = verifiedJob(body, request);
    if (body.action === "snapshot") {
      return json({ success: true, marker: Date.now() });
    }
    if (body.action !== "recover") return json({ success: false, error: "지원하지 않는 작업입니다." }, 400);
    if (job.status === "complete") return json({ success: true, complete: true });

    const candidate = latestAudioAfter(Number(body.marker || 0));
    if (!candidate) return json({ success: true, pending: true });
    const buffer = fs.readFileSync(candidate.filePath);
    const track = saveImportedMusic({
      trackNum: job.trackNum,
      jobId: job.jobId,
      jobToken,
      title: job.title,
      prompt: job.prompt,
      originalName: candidate.name,
      mimeType: "audio/mpeg",
      duration: Number(body.duration || 180),
      buffer
    });
    return json({ success: true, complete: true, track, sourceName: candidate.name });
  } catch (error) {
    return json({ success: false, error: error.message }, error.status || 500);
  }
}
