import fs from "fs";
import os from "os";
import path from "path";
import { NextResponse } from "next/server";
import { saveImportedMusic } from "../../../../utils/gemini-music-server";

export const runtime = "nodejs";

function json(body, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request) {
  try {
    const body = await request.json();
    const jobToken = String(body.jobToken || request.headers.get("x-lofi-job-token") || "");
    const downloadsRoot = path.resolve(os.homedir(), "Downloads");
    const sourcePath = path.resolve(String(body.downloadPath || ""));
    const relativeToDownloads = path.relative(downloadsRoot, sourcePath);
    if (!relativeToDownloads || relativeToDownloads.startsWith("..") || path.isAbsolute(relativeToDownloads)) {
      return json({ success: false, error: "다운로드 폴더 밖의 파일은 자동으로 가져올 수 없습니다." }, 403);
    }
    if (!/\.(mp3|wav|m4a|aac|ogg|flac|webm)$/i.test(sourcePath) || !fs.existsSync(sourcePath)) {
      return json({ success: false, error: "완료된 음악 다운로드 파일을 찾지 못했습니다." }, 404);
    }
    const buffer = fs.readFileSync(sourcePath);
    if (buffer.length < 32 * 1024 || buffer.length > 150 * 1024 * 1024) {
      return json({ success: false, error: "다운로드된 음악 파일 크기가 비정상입니다." }, 422);
    }
    const duration = Number(body.duration || 0);
    if (!Number.isFinite(duration) || duration < 5 || duration > 1200) {
      return json({ success: false, error: "음악 재생 시간이 비정상입니다." }, 422);
    }
    const track = saveImportedMusic({
      trackNum: body.trackNum,
      jobId: String(body.jobId || ""),
      jobToken,
      title: String(body.title || ""),
      prompt: String(body.prompt || ""),
      originalName: path.basename(sourcePath),
      mimeType: "audio/mpeg",
      duration,
      buffer
    });
    return json({ success: true, track });
  } catch (error) {
    return json({ success: false, error: error.message }, error.status || 500);
  }
}
