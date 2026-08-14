import { NextResponse } from "next/server";

/**
 * POST /api/generate-images
 * Generates 5 AI scene prompts using user selected Gemini model via direct REST API call.
 */
export async function POST(request) {
  try {
    const { topic = "비 내리는 한옥 대청마루 가야금 공부 로파이", modelName = "gemini-flash-latest" } = await request.json();
    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey || apiKey === "your_gemini_api_key_here") {
      return NextResponse.json({ error: "GEMINI_API_KEY가 없습니다." }, { status: 500 });
    }

    const cleanModelName = modelName.replace(/^models\//, "");
    const promptText = `
      You are an elite Hollywood visual art director & YouTube High-CTR Thumbnail Data Scientist specializing in Korean Lofi & K-Aesthetic channels.
      User requested video topic: "${topic}"

      1. OFFICIAL DOKKAEBI CHARACTER MANDATE: Whenever generating a Dokkaebi character, describe the character as: "a muscular humanoid cyber-folklore Dokkaebi (Oni) with glowing cyan horns and a fierce face". The outfit should naturally match the scene context (e.g., comfortable casual shorts, jjimjilbang sauna uniform, or traditional hanbok cyber-armor), NO headphones by default unless requested, BUT MUST ALWAYS HOLD OR CARRY: "a neon-glowing spiked bat Dokkaebi Club".
      2. SAFETY POLICY COMPLIANCE (STRICT NO MINOR RULE): NEVER use words like "child", "kid", "little girl", "underage", or "minor" in any prompt to prevent safety policy blocks from Gemini/Midjourney/Veo. Always describe characters as "cute young adult woman", "cyberpunk Dokkaebi", "chibi adult", or "young adult".
      3. LOFI ANIME ART STYLE MANDATE (NO PHOTOREALISM): Every prompt MUST specify 2D/3D lofi concept art or lofi anime illustration style (e.g., "cozy lofi concept art, Studio Ghibli inspired art style, digital artwork, cyber-folklore lofi aesthetic"). NEVER use words like "photorealistic", "real life photo", or "photograph".
      4. STRICT NO SWEAT RULE: NEVER include sweat, sweat droplets, glistening forehead, or perspiration in any prompt. Always specify "NO sweat".
      5. NATIVE AMERICAN ENGLISH: English prompts MUST use authentic, fluent American English lofi scene descriptions.
      6. DOUBLE PROMPT MANDATE: Generate BOTH a Midjourney thumbnail prompt (thumbEn) AND a video loop animation prompt (videoPromptEn).

      Provide output in raw JSON with key "candidates" array containing 5 objects:
      [
        {
          "id": 1,
          "title": "후보 1: [Short Korean scene title related to ${topic}]",
          "prompt": "[Detailed Korean description of lofi anime scene with character related to ${topic}]",
          "thumbEn": "High resolution YouTube thumbnail, --ar 16:9 --v 6.0, cozy 2D lofi anime illustration style, Studio Ghibli inspired digital art, [detailed English lofi anime character & cozy scene description], vibrant anime lighting, masterwork",
          "videoPromptEn": "A seamless 8-second video loop, static locked-off camera, NO camera movement, NO zoom, cozy 2D lofi anime animation style, [insert lofi anime character and action], clean 4k, smooth animation, perfect repeating loop"
        },
        ...
      ]
      Output ONLY valid raw JSON without markdown.
    `;

    const apiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${cleanModelName}:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: promptText }] }]
        })
      }
    );

    const data = await apiRes.json();
    if (!apiRes.ok) {
      return NextResponse.json(
        { error: data.error?.message || `Gemini 비주얼 기획 실패 (${apiRes.status})` },
        { status: apiRes.status }
      );
    }

    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
    const cleanJson = rawText.replace(/^```json/, "").replace(/```$/, "").trim();
    const parsed = JSON.parse(cleanJson);
    if (!Array.isArray(parsed.candidates) || parsed.candidates.length !== 5) {
      throw new Error("Gemini가 정확히 5개의 비주얼 기획을 반환하지 않았습니다.");
    }
    return NextResponse.json({ candidates: parsed.candidates });
  } catch (error) {
    console.error("Failed to generate prompts:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
