const { GoogleGenerativeAI } = require("@google/generative-ai");
/**
 * Helper to call Gemini for text and SEO generation with authentic Korean Dokkaebi Heritage Philosophy
 */
class GeminiHelper {
  constructor() {
    this.activeKeyIndex = 0;
  }

  getApiKeys() {
    const keys = [];
    if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== "your_gemini_api_key_here") {
      keys.push(process.env.GEMINI_API_KEY);
    }
    if (process.env.GEMINI_API_KEY_BACKUP && process.env.GEMINI_API_KEY_BACKUP !== "your_gemini_api_key_backup_here") {
      keys.push(process.env.GEMINI_API_KEY_BACKUP);
    }
    return keys;
  }

  getActiveApiKey() {
    const keys = this.getApiKeys();
    if (keys.length === 0) return null;
    const index = this.activeKeyIndex % keys.length;
    return keys[index];
  }

  rotateKey() {
    const keys = this.getApiKeys();
    if (keys.length === 0) return;
    this.activeKeyIndex = (this.activeKeyIndex + 1) % keys.length;
    console.log(`[Gemini API Key Rotated] Active key index is now: ${this.activeKeyIndex}`);
  }

  getGenAI() {
    const apiKey = this.getActiveApiKey();
    if (apiKey && apiKey !== "your_gemini_api_key_here") {
      return new GoogleGenerativeAI(apiKey);
    }
    return null;
  }

  isConfigured() {
    return this.getGenAI() !== null;
  }

  async runWithRetry(fn) {
    const keys = this.getApiKeys();
    if (keys.length === 0) throw new Error("GEMINI_API_KEY가 설정되지 않았습니다.");
    let lastError = null;
    for (let attempt = 0; attempt < keys.length; attempt++) {
      try {
        const genAI = this.getGenAI();
        if (!genAI) {
          throw new Error("Gemini AI client not configured.");
        }
        return await fn(genAI);
      } catch (err) {
        lastError = err;
        console.warn(`[Gemini execution failed with key index ${this.activeKeyIndex}]:`, err.message || err);
        this.rotateKey();
      }
    }
    throw lastError;
  }

  async getWorkingGenerativeModel(genAI) {
    const apiKey = this.getActiveApiKey();
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`);
      if (res.ok) {
        const data = await res.json();
        const validModels = (data?.models || []).filter(m => 
          m.supportedGenerationMethods && m.supportedGenerationMethods.includes("generateContent")
        );
        if (validModels.length > 0) {
          const bestModel = validModels.find(m => m.name.includes("flash")) || validModels[0];
          const cleanName = bestModel.name.replace(/^models\//, "");
          return genAI.getGenerativeModel({ model: cleanName });
        }
      }
    } catch (e) {
      console.warn("[ListModels lookup warn]:", e.message);
    }
    return genAI.getGenerativeModel({ model: "gemini-flash-latest" });
  }

  /**
   * Generates authentic Dokkaebi Heritage YouTube Metadata (Title, Description with Lore Storytelling, Chapters, Tags)
   */
  async generateMetadata({ theme, enHookTitle, durationHours = 1 }) {
    return this.runWithRetry(async (genAI) => {
      const model = await this.getWorkingGenerativeModel(genAI);
      const prompt = `You are the Master Creative Director for "Dokkaebi Lofi" (도깨비 로파이 스튜디오).
Generate YouTube metadata for theme: "${enHookTitle || theme}".

STRICT RULES & BRAND TONE:
1. Title structure MUST follow this exact hybrid format: "[Universal Search Keywords + Translated Instrument Name] | Dokkaebi Lofi [${durationHours} HOURS]". The first part (before the pipe |) MUST consist of high-volume, broad English search keywords (e.g., Cozy Cafe Rain, Study Lofi, Chill Beats, Relaxing Music) combined with the translated traditional instrument name (e.g., Gayageum Zither, Haegeum Fiddle, Daegeum Flute). Do NOT use obscure Korean cultural words in the first part. The part after the pipe MUST be exactly: "| Dokkaebi Lofi [${durationHours} HOURS]". The total title length must be between 80 and 95 characters.
2. ALL output fields (title, description, tags, thumbnails, and prompts) MUST be written in 100% English. DO NOT use any Korean (Hangul) characters under any circumstances. If the input theme is in Korean, translate it to English.
3. Description MUST include:
   - Slogan: "Objects remember human warmth. Music remembers human nights. From that memory, a Dokkaebi is born."
   - Cultural explanation without hostility (e.g., "Dokkaebi and Oni belong to different cultural traditions").
   - Mention the 4 forms: Fire, Human, Objects, Music.
   - Mention "A Dokkaebi guardian mask inspired by ancient Korean roof-tile motifs known as gwimyeonwa."
   - AI Transparency Clause EXACTLY as:
     "🎶 Music composition & audio generation powered by Google Lyria 3.\n📜 Concept, creative direction, track selection, arrangement, worldbuilding & visual production by Dokkaebi Lofi Studio."
4. NO EXAGGERATED CLAIMS. Do not promise guaranteed wealth or miracle cures. Focus on cultural inspiration and cozy ambiance.
5. Output strictly valid JSON with keys: 
   - "title" (string)
   - "description" (string)
   - "tags" (array of strings)
   - "chapters" (array of {time, title})
   - "thumbnails" (array of 3 objects: {type: 'A_Mood' | 'B_Contrast' | 'C_Character', text: 'up to 3 words or empty', prompt: 'visual description for Midjourney'})
   - "shortsVisualPrompt" (string: 15-30s hook description, e.g. "First 1s: close up of object. Next 2s: transformation into Dokkaebi.")

JSON:`;

      const result = await model.generateContent(prompt);
      const text = result.response.text();
      const cleaned = text.replace(/```json/g, "").replace(/```/g, "").trim();
      return JSON.parse(cleaned);
    });
  }

}

module.exports = new GeminiHelper();
