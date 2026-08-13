import { NextResponse } from "next/server";
import { saveImportedMusic } from "../../../../utils/gemini-music-server";

export const runtime = "nodejs";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Lofi-Job-Token",
  "Access-Control-Allow-Private-Network": "true",
  "Vary": "Origin, Access-Control-Request-Private-Network",
  "Cache-Control": "no-store"
};

function json(body, status = 200) {
  return NextResponse.json(body, { status, headers: CORS_HEADERS });
}

function looksLikeAudio(buffer, mimeType) {
  const type = String(mimeType || "").toLowerCase();
  if (type.startsWith("audio/")) return true;
  if (buffer.length < 12) return false;
  const head = buffer.subarray(0, 12).toString("latin1");
  return head.startsWith("ID3") || head.startsWith("RIFF") || head.startsWith("OggS") ||
    head.startsWith("fLaC") || head.includes("ftyp") || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0);
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(request) {
  try {
    const form = await request.formData();
    const file = form.get("file");
    const jobToken = String(form.get("jobToken") || request.headers.get("x-lofi-job-token") || "");
    if (!file || typeof file.arrayBuffer !== "function") {
      return json({ success: false, error: "음악 파일이 없습니다." }, 400);
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    if (buffer.length < 32 * 1024) {
      return json({ success: false, error: "음악 파일이 너무 작아 손상된 결과로 판단했습니다." }, 422);
    }
    if (buffer.length > 150 * 1024 * 1024) {
      return json({ success: false, error: "음악 파일이 150MB 제한을 초과했습니다." }, 413);
    }
    if (!looksLikeAudio(buffer, file.type)) {
      return json({ success: false, error: "재생 가능한 오디오 형식으로 확인되지 않았습니다." }, 415);
    }

    const duration = Number(form.get("duration") || 0);
    if (!Number.isFinite(duration) || duration < 5 || duration > 1200) {
      return json({ success: false, error: "음악 재생 시간이 비정상입니다. 다시 생성해 주세요." }, 422);
    }

    const track = saveImportedMusic({
      trackNum: form.get("trackNum"),
      jobId: String(form.get("jobId") || ""),
      jobToken,
      title: String(form.get("title") || ""),
      prompt: String(form.get("prompt") || ""),
      originalName: file.name,
      mimeType: file.type,
      duration,
      buffer
    });
    return json({ success: true, track });
  } catch (error) {
    return json({ success: false, error: error.message }, error.status || 500);
  }
}
