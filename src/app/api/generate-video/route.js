import { NextResponse } from "next/server";

export async function POST(request) {
  try {
    const { prompt } = await request.json();
    if (!String(prompt || "").trim()) {
      return NextResponse.json({ error: "비디오 프롬프트가 필요합니다." }, { status: 400 });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === "your_gemini_api_key_here") {
      return NextResponse.json({ error: "GEMINI_API_KEY가 설정되지 않았습니다." }, { status: 500 });
    }

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/veo-2.0-generate-001:predictLongRunning?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: String(prompt).trim(),
          aspectRatio: "16:9",
          durationSeconds: 8,
          personGeneration: "allow_adult"
        })
      }
    );
    const data = await response.json();
    if (!response.ok || !data.name) {
      return NextResponse.json(
        { error: data.error?.message || `Gemini 비디오 생성 요청 실패 (${response.status})` },
        { status: response.ok ? 502 : response.status }
      );
    }

    return NextResponse.json({
      operationName: data.name,
      model: "gemini-veo-2.0",
      message: "Gemini 8초 비디오 생성을 시작했습니다."
    });
  } catch (error) {
    console.error("[generate-video route error]", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
