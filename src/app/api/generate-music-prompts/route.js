import { NextResponse } from "next/server";

/**
 * POST /api/generate-music-prompts
 * Generates 20 custom 3-minute Lofi music prompts (Lyria / Suno / Udio ready) based on user's topic.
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
      You are an expert AI Music Producer & YouTube/Reels Trend Algorithm Data Scientist specialized in Lofi, Chillhop, Jazz, Synthwave, and Solfeggio 432Hz Ambient playlists.
      User requested video topic & genre: "${topic}"
      
      AI TREND ALGORITHM SYNTHESIZER (ChatGPT + Naver + Wiki + YouTube Shorts Algorithm Data):
      - 0~3 SEC VIRAL HOOK: Every track must start with an instant catchy melodic riff matching the topic "${topic}" in the first 3 seconds to lock 100% viewer retention before scrolling.
      - SEAMLESS LOOPING: Audio tail matches start seamlessly so viewers listen 2x (boosting YouTube Shorts algorithm score).
      - KOREAN INSTRUMENT DIVERSITY MANDATE: Do NOT repeat only one or two instruments. You MUST dynamically mix and match a rich variety of traditional Korean instruments across the 20 tracks to prevent repetitive, boring albums:
        * String Instruments: 가야금 (Gayageum), 거문고 (Geomungo), 해금 (Haegeum), 아쟁 (Ajaeng), 양금 (Yanggeum)
        * Wind Instruments: 대금 (Daegeum), 단소 (Danso), 피리 (Piri), 태평소 (Taepyeongso), 소금 (Sogeum)
        * Percussion Instruments (crucial for beats): 장구 (Janggu), 북 (Buk), 꽹과리 (Kkwaenggwari), 징 (Jing), 편종 (Pyeonjong)
      - STUDY/FOCUS CONSISTENCY: The user topic is a study-lofi album. Every track must support studying, reading, coding, or concentration. Keep variety in instruments and energy, but never turn any track into sleep music.
      - FORBIDDEN WORDS AND INTENT: Do not use "sleep", "deep sleep", "slumber", "bedtime", or music intended to make the listener fall asleep. Prefer "study", "focus", "concentration", "reading", and "productive calm".
      - 20-TRACK STORYTELLING ARC:
        * Tracks 1-4 (Phase 1): Familiar Warm Entry (Soft melody + smooth chillhop beat).
        * Tracks 5-10 (Phase 2): Subtle Fusion (Enriched harmonic layers and main theme melodies).
        * Tracks 11-16 (Phase 3): Deep Reverie (Atmospheric ASMR rain/ambient textures + 432Hz Alpha Wave).
        * Tracks 17-20 (Phase 4): Warm Afterglow (Soothing Rhodes piano & soft sub-bass wrap up).
      - EVERY PROMPT must explicitly include: "3-minute full length instrumental composition, 180 seconds duration".
 
      Generate exactly 20 UNIQUE 3-minute Lofi song prompts following this 20-track album arc.
      TITLE PAIRING IS STRICT: titleKo and titleEn are the same song title in two languages.
      titleKo must be Korean for the upper track list. titleEn must be its faithful natural English translation for YouTube SEO chapters and filenames.
      Never invent a different English title, and never put Korean text in titleEn.
      
      Output ONLY valid raw JSON with key "musicPrompts" array containing 20 objects:
      [
        {
          "trackNumber": 1,
          "titleKo": "트랙 01: [Short Korean Song Title related to ${topic}]",
          "titleEn": "Track 01: [Natural English translation of titleKo]",
          "bpm": "72 BPM",
          "mood": "Familiar Lofi Entry",
          "promptKo": "[Detailed Korean audio production description following the album arc, specifying which unique Korean instruments and TPO mood is featured]",
          "promptEn": "[Detailed English music prompt for Suno / Udio / MusicFX: 3-minute full length instrumental composition, 180 seconds duration, featuring a specific combination of Korean instruments like Yanggeum, Taepyeongso, Piri, Geomungo, Janggu drums mixed with lofi chillhop beats, related to ${topic}]"
        },
        ...
      ]
      No markdown, ONLY valid JSON.
    `;

    const apiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${cleanModelName}:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: promptText }] }],
          generationConfig: {
            responseMimeType: "application/json",
            responseSchema: {
              type: "OBJECT",
              required: ["musicPrompts"],
              properties: {
                musicPrompts: {
                  type: "ARRAY",
                  minItems: 20,
                  maxItems: 20,
                  items: {
                    type: "OBJECT",
                    required: ["trackNumber", "titleKo", "titleEn", "bpm", "mood", "promptKo", "promptEn"],
                    properties: {
                      trackNumber: { type: "INTEGER" },
                      titleKo: { type: "STRING" },
                      titleEn: { type: "STRING" },
                      bpm: { type: "STRING" },
                      mood: { type: "STRING" },
                      promptKo: { type: "STRING" },
                      promptEn: { type: "STRING" }
                    }
                  }
                }
              }
            }
          }
        })
      }
    );

    const data = await apiRes.json();
    if (!apiRes.ok) {
      return NextResponse.json(
        { error: data.error?.message || `Gemini 음악 기획 실패 (${apiRes.status})` },
        { status: apiRes.status }
      );
    }

    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
    const cleanJson = rawText.replace(/^```json/, "").replace(/```$/, "").trim();
    const parsed = JSON.parse(cleanJson);
    if (!Array.isArray(parsed.musicPrompts) || parsed.musicPrompts.length !== 20) {
      throw new Error("Gemini가 정확히 20개의 음악 기획을 반환하지 않았습니다.");
    }

    const musicPrompts = parsed.musicPrompts.map((item, index) => ({
      ...item,
      trackNumber: index + 1,
      titleKo: String(item.titleKo || item.title || "").trim(),
      titleEn: String(item.titleEn || "").trim()
    }));
    if (!musicPrompts.every((item) => item.titleKo && item.titleEn)) {
      throw new Error("Gemini 음악 기획에 한글 제목 또는 영문 번역 제목이 빠져 있습니다.");
    }
    return NextResponse.json({ musicPrompts });
  } catch (error) {
    console.error("Failed to generate music prompts:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
