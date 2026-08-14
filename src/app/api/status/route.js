import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
const geminiHelper = require("@/utils/gemini");
const youtubeHelper = require("@/utils/youtube-helper");

async function fetchGeminiModels() {
  const apiKey = geminiHelper.getActiveApiKey();
  if (!apiKey) throw new Error("GEMINI_API_KEY가 설정되지 않았습니다.");

  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`, {
    cache: "no-store"
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Gemini 모델 조회 실패 (${response.status}): ${detail.slice(0, 300)}`);
  }

  const data = await response.json();
  return (data.models || [])
    .filter((model) => model.supportedGenerationMethods?.includes("generateContent"))
    .map((model) => ({
      id: String(model.name || "").replace(/^models\//, ""),
      displayName: model.displayName || String(model.name || "").replace(/^models\//, "")
    }))
    .filter((model) => model.id);
}

export async function GET(request) {
  const headers = {
    "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
    "Pragma": "no-cache",
    "Expires": "0"
  };

  try {
    const outputDir = path.join(process.cwd(), "output");
    const statusPath = path.join(outputDir, "status.json");
    let renderInfo = { status: "idle", progress: 0, log: "스튜디오 렌더링 엔진 준비 완료 (Local 4K FFmpeg Engine)" };

    if (fs.existsSync(statusPath)) {
      try {
        const fileContent = fs.readFileSync(statusPath, "utf-8");
        const parsed = JSON.parse(fileContent);
        renderInfo = {
          status: parsed.status || "idle",
          progress: typeof parsed.progress === "number" ? parsed.progress : 0,
          log: parsed.log || "렌더링 진행 중...",
          videoPath: parsed.videoPath || "",
          videoName: parsed.videoName || ""
        };
      } catch {}
    }

    const { searchParams } = new URL(request.url);
    const chosenModel = searchParams.get("model");
    const wantsModels = searchParams.get("models") === "1";

    if (chosenModel || wantsModels) {
      const models = await fetchGeminiModels();
      if (chosenModel && !models.some((model) => model.id === chosenModel.replace(/^models\//, ""))) {
        return NextResponse.json({
          success: false,
          message: `선택한 Gemini 모델을 사용할 수 없습니다: ${chosenModel}`,
          models
        }, { status: 400, headers });
      }
      return NextResponse.json({
        success: true,
        status: "ok",
        connectedModel: chosenModel || undefined,
        defaultModel: models.find((model) => model.id.includes("flash"))?.id || models[0]?.id,
        models
      }, { headers });
    }

    return NextResponse.json({
      status: renderInfo.status,
      progress: renderInfo.progress,
      log: renderInfo.log,
      videoPath: renderInfo.videoPath,
      videoName: renderInfo.videoName,
      isYouTubeConnected: youtubeHelper.isAuthenticated()
    }, { headers });
  } catch (error) {
    return NextResponse.json({ status: "error", message: error.message }, { status: 500, headers });
  }
}
