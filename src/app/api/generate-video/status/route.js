import { NextResponse } from "next/server";

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const operationName = searchParams.get("name");
    if (!operationName) {
      return NextResponse.json({ error: "작업 이름이 필요합니다." }, { status: 400 });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === "your_gemini_api_key_here") {
      return NextResponse.json({ error: "GEMINI_API_KEY가 설정되지 않았습니다." }, { status: 500 });
    }

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/${operationName}?key=${apiKey}`,
      { cache: "no-store" }
    );
    const data = await response.json();
    if (!response.ok) {
      return NextResponse.json(
        { error: data.error?.message || "Gemini 비디오 상태 조회에 실패했습니다." },
        { status: response.status }
      );
    }

    if (!data.done) return NextResponse.json({ done: false });
    if (data.error) {
      return NextResponse.json({ done: true, error: data.error.message || "비디오 생성에 실패했습니다." });
    }

    const samples = data.response?.generateVideoResponse?.generatedSamples || [];
    const rawUri = samples[0]?.video?.uri || samples[0]?.uri;
    if (!rawUri) {
      return NextResponse.json({ done: true, error: "완성된 비디오 주소가 없습니다." });
    }

    const videoUrl = rawUri.includes("key=") ? rawUri : `${rawUri}&key=${apiKey}`;
    return NextResponse.json({ done: true, videoUrl });
  } catch (error) {
    console.error("[generate-video/status error]", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
