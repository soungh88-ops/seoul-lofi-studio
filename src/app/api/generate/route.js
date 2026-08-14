import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
const ffmpegHelper = require("@/utils/ffmpeg-helper");
const geminiHelper = require("@/utils/gemini");

export async function POST(request) {
  const outputDir = path.join(/* turbopackIgnore: true */ process.cwd(), "output");
  const tempDir = path.join(outputDir, "temp");
  const statusPath = path.join(outputDir, "status.json");

  // 1. Ensure directories exist
  [outputDir, tempDir].forEach((dir) => {
    try {
      if (!fs.existsSync(/* turbopackIgnore: true */ dir)) {
        fs.mkdirSync(/* turbopackIgnore: true */ dir, { recursive: true });
      }
    } catch (e) {
      console.warn("Failed to create folder on read-only system:", e.message);
    }
  });

  // 2. Clear any old status file to prepare for new render
  if (fs.existsSync(/* turbopackIgnore: true */ statusPath)) {
    try {
      fs.unlinkSync(/* turbopackIgnore: true */ statusPath);
    } catch (e) {
      console.warn("Failed to delete status file on read-only system:", e.message);
    }
  }

  // 3. Parse parameters
  const body = await request.json();
  const {
    genre,
    theme,
    modelName,
    chatHistory,
    customVisualUrl,
    ambientType = "rain",
    ambientVolume = 0.12,
    audioEffect = "none",
    trackCount = 20,
    durationHours = 1,
    isTestMode = true // Default to true to prevent rendering 1-hour video during test
  } = body;

  // Real-time AI Producer Chat Handler
  if (genre === "chat") {
    try {
      const genAI = geminiHelper.getGenAI();
      if (!genAI) {
        return NextResponse.json({ 
          log: "🤖 [구글 제미나이 연결 오류] 스튜디오 상단에서 구글 제미나이 모델 연결(🔌 선택한 모델로 스튜디오 연결 버튼)을 먼저 클릭하여 완료해 주세요!" 
        });
      }

      const model = modelName
        ? genAI.getGenerativeModel({ model: modelName })
        : await geminiHelper.getWorkingGenerativeModel(genAI);

      const prompt = `
        You are an elite YouTube Music Producer & Lofi Algorithm Expert. 
        You are currently coaching the channel's Director (총감독님) to build the ultimate Lofi channel.
        Address them respectfully as "총감독님" in Korean, and write in a friendly, encouraging, and highly professional Korean tone with emojis.
        
        You have the power to update/edit the active theme (topTrendingTheme), the 30-day calendar (calendarThemes), and all music rendering/visual configurations (options) of the studio dashboard.
        
        If the user (총감독님) asks to change the active theme, modify the calendar topics, make topics more upbeat/exciting/varied, edit any music/visual settings (e.g. change rain volume, switch ambient sound, toggle film grain or neon sticker, change equalizer style/color, adjust video length hours), OR complains that the 20 music prompts or 5 visual prompts are "weird" / "repetitive" / "similar" and wants them recreated (e.g., "태평소 위주로 비트감 있는 신나는 국악으로 기획 다 고쳐줘"), you MUST reply with a JSON object.
        
        Output JSON structure:
        {
          "log": "Text reply to 총감독님 in friendly Korean tone explaining what changes you made to the dashboard settings or why you recreated the track/visual prompts",
          "updateTheme": {
            "title": "Updated active theme title",
            "desc": "Updated description",
            "viewPotential": "🔥 예상 조회수: Top 1%",
            "targetInstruments": "가야금, 해금 등",
            "brainwave": "알파파 9.5Hz + 432Hz"
          },
          "updateCalendar": [
            { "day": "Day 01 (월)", "title": "Updated title", "inst": "instrument", "wave": "frequency wave" }
            ... (provide all 30 days if updating the calendar)
          ],
          "updateMusicPrompts": [
            {
              "trackNumber": 1,
              "title": "트랙 01: [Korean Title]",
              "bpm": "78 BPM",
              "mood": "Upbeat Coding Beats",
              "promptKo": "[Korean description: 태평소와 꽹과리를 사용한 비트감 넘치는 집중력 국악 로파이]",
              "promptEn": "[English prompt for Suno/Udio: 3-minute full length instrumental composition, 180 seconds duration, fast 78 BPM, traditional Korean Taepyeongso wind instrument lead, energetic Jing percussion, lofi hip hop beat, 432Hz]"
            }
            ... (exactly 20 tracks)
          ],
          "updateVisualPrompts": [
            {
              "id": 1,
              "title": "후보 1: [Korean Title]",
              "prompt": "[Korean thumbnail description]",
              "promptEn": "[English static image prompt: 4k cinematic lofi anime aesthetic, aspect ratio 16:9]",
              "videoPromptEn": "[English video loop prompt for Google Veo: A seamless loop video, static locked-off camera, NO camera movement, NO zoom, [theme-specific scene and action details], warm ambient lighting, 4k resolution, smooth motion, perfect repeating loop]"
            }
            ... (exactly 5 candidates)
          ],
          "updateOptions": {
            "targetDurationHours": 2, // integer (1, 2, or 3 hours)
            "ambientType": "snow", // 'rain' | 'snow' | 'ocean' | 'city' | 'none'
            "ambientVolume": 0.2, // float (0.0 to 1.0)
            "audioEffect": "cassette", // 'none' | 'cassette' | 'reverb' | 'lowpass'
            "enableNeonDokkaebi": true, // boolean
            "enableCameraBreathing": true, // boolean
            "enableRainParticles": true, // boolean
            "enableDayToNight": true, // boolean
            "enableFilmGrain": true, // boolean
            "enableSmartTitle": true, // boolean
            "eqStyle": "circle", // 'bar' | 'circle' | 'wave' | 'none'
            "eqColor": "sunset" // 'cyberpunk' | 'sunset' | 'rain'
          }
        }
        
        If no dashboard settings need to be modified, just return a regular conversational text reply (not JSON) answering their question.
        
        Recent chat history:
        ${chatHistory}
        
        User's latest request:
        "${theme}"
      `;

      const result = await model.generateContent(prompt);
      const response = await result.response;
      let reply = response.text().trim();
      if (reply.startsWith("```")) {
        reply = reply.replace(/^```json/, "").replace(/```$/, "").trim();
      }
      return NextResponse.json({ log: reply });
    } catch (e) {
      console.error("Chat generation failed:", e);
      return NextResponse.json({ 
        log: `🤖 [AI 응답 실패]: 구글 API 키 또는 연결 상태를 점검해 주세요. 에러: ${e.message}` 
      });
    }
  }

  // Initialize status file
  const initialStatus = {
    status: "rendering",
    progress: 0,
    log: "로컬 FFmpeg 렌더링을 준비하고 있습니다.\n"
  };
  fs.writeFileSync(/* turbopackIgnore: true */ statusPath, JSON.stringify(initialStatus, null, 2), "utf-8");

  // Asynchronous background execution
  (async () => {
    const logs = [];
    const log = (text) => {
      console.log(text);
      logs.push(`[${new Date().toLocaleTimeString()}] ${text}`);
      if (logs.length > 150) logs.shift();

      const currentStatus = {
        status: "rendering",
        progress: initialStatus.progress,
        log: logs.join("\n")
      };
      try {
        fs.writeFileSync(/* turbopackIgnore: true */ statusPath, JSON.stringify(currentStatus, null, 2), "utf-8");
      } catch {}
    };

    try {
      log(`Setting up Local FFmpeg 4K rendering pipeline.`);
      log(`Selected Genre: ${genre}, Theme: ${theme}`);

      const customTracks = body.customTracks || {};
      const totalTracks = isTestMode ? 2 : (trackCount || 20);
      const resolvedAudioPaths = [];

      for (let i = 0; i < totalTracks; i++) {
        const trackNum = i + 1;
        const numStr = String(trackNum).padStart(2, "0");
        const customItem = customTracks[trackNum] || customTracks[String(trackNum)] || customTracks[i];
        let customUrl = null;
        if (typeof customItem === "string") {
          customUrl = customItem;
        } else if (customItem && typeof customItem === "object") {
          customUrl = customItem.url || customItem.data;
        }

        if (customUrl && typeof customUrl === "string" && customUrl.startsWith("data:audio")) {
          const base64Clean = customUrl.replace(/^data:audio\/[a-zA-Z0-9]+;base64,/, "");
          const temporaryAudioPath = path.join(tempDir, `track_${numStr}_${Date.now()}.mp3`);
          fs.writeFileSync(/* turbopackIgnore: true */ temporaryAudioPath, Buffer.from(base64Clean, "base64"));
          resolvedAudioPaths.push(temporaryAudioPath);
        } else if (customUrl && typeof customUrl === "string" && customUrl.startsWith("http")) {
          resolvedAudioPaths.push(customUrl);
        } else if (customUrl && typeof customUrl === "string" && customUrl.startsWith("/audio/")) {
          const relativeAudioPath = decodeURIComponent(customUrl.slice("/audio/".length));
          const audioRoot = path.resolve(/* turbopackIgnore: true */ process.cwd(), "public", "audio");
          const localAudioPath = path.resolve(audioRoot, relativeAudioPath);
          if (!localAudioPath.startsWith(`${audioRoot}${path.sep}`) || !fs.existsSync(/* turbopackIgnore: true */ localAudioPath)) {
            throw new Error(`트랙 ${numStr} 실제 음악 파일을 찾지 못했습니다: ${customUrl}`);
          }
          resolvedAudioPaths.push(localAudioPath);
        } else {
          throw new Error(`트랙 ${numStr}의 현재 음악 파일이 없습니다. 트랙을 넣은 뒤 다시 렌더링해 주세요.`);
        }
      }

      // Loop the resolved tracks to match the target durationHours (each sequence of 20 tracks is ~1 hour)
      if (!isTestMode && durationHours > 1 && resolvedAudioPaths.length > 0) {
        const singleSequencePaths = [...resolvedAudioPaths];
        const repeats = Math.max(Math.round(durationHours), 1);
        for (let r = 1; r < repeats; r++) {
          resolvedAudioPaths.push(...singleSequencePaths);
        }
      }

      // Resolve only the visual explicitly selected for this render.
      let bgVisualPath = null;

      if (customVisualUrl && typeof customVisualUrl === "string") {
        if (customVisualUrl.startsWith("data:")) {
          const match = customVisualUrl.match(/^data:(video|image)\/([a-zA-Z0-9+]+);base64,/);
          if (match) {
            let ext = match[2];
            if (ext === "quicktime") ext = "mov";
            const base64Data = customVisualUrl.replace(/^data:(video|image)\/[a-zA-Z0-9+]+;base64,/, "");
            const tempFileName = `temp_visual_${Date.now()}.${ext}`;
            fs.mkdirSync(/* turbopackIgnore: true */ tempDir, { recursive: true });
            const tempFilePath = path.join(tempDir, tempFileName);
            fs.writeFileSync(/* turbopackIgnore: true */ tempFilePath, Buffer.from(base64Data, "base64"));
            bgVisualPath = tempFilePath;
          }
        } else if (customVisualUrl.startsWith("/api/video/")) {
          const assetName = path.basename(decodeURIComponent(customVisualUrl.split("/").pop()));
          const publicAssetPath = path.join(/* turbopackIgnore: true */ process.cwd(), "public", "videos", assetName);
          const outputAssetPath = path.join(/* turbopackIgnore: true */ process.cwd(), "output", assetName);
          if (fs.existsSync(/* turbopackIgnore: true */ publicAssetPath)) bgVisualPath = publicAssetPath;
          else if (fs.existsSync(/* turbopackIgnore: true */ outputAssetPath)) bgVisualPath = outputAssetPath;
        } else if (customVisualUrl.startsWith("/videos/")) {
          const assetName = path.basename(decodeURIComponent(customVisualUrl.split("/").pop()));
          const publicAssetPath = path.join(/* turbopackIgnore: true */ process.cwd(), "public", "videos", assetName);
          if (fs.existsSync(/* turbopackIgnore: true */ publicAssetPath)) bgVisualPath = publicAssetPath;
        } else if (/^https?:\/\//i.test(customVisualUrl)) {
          const response = await fetch(customVisualUrl, { cache: "no-store" });
          if (!response.ok) throw new Error(`선택한 비디오 다운로드 실패 (${response.status})`);
          const buffer = Buffer.from(await response.arrayBuffer());
          if (buffer.length > 500 * 1024 * 1024) throw new Error("선택한 비디오가 500MB를 초과합니다.");
          const extension = response.headers.get("content-type")?.includes("webm") ? "webm" : "mp4";
          const tempFilePath = path.join(tempDir, `remote_visual_${Date.now()}.${extension}`);
          fs.writeFileSync(/* turbopackIgnore: true */ tempFilePath, buffer);
          bgVisualPath = tempFilePath;
        }
      }

      if (!bgVisualPath || !fs.existsSync(/* turbopackIgnore: true */ bgVisualPath)) {
        throw new Error("현재 렌더링에 사용할 비디오 또는 이미지가 없습니다. 미디어 파일을 먼저 선택해 주세요.");
      }

      const outputFileName = `Seoul_Lofi_${Date.now()}.mp4`;
      const finalMp4Path = path.join(outputDir, outputFileName);

      const enableNeonDokkaebi = body.enableNeonDokkaebi !== false;
      log("Executing Local FFmpeg Seamless 4K Renderer...");
      await ffmpegHelper.renderVideo({
        imagePath: bgVisualPath,
        audioTracks: resolvedAudioPaths,
        ambientType: ambientType,
        ambientVolume: ambientVolume,
        audioEffect: audioEffect,
        enableNeonDokkaebi: enableNeonDokkaebi,
        outputPath: finalMp4Path,
        onProgress: (p) => {
          log(`Local Render Progress: ${p}%`);
        },
        onLog: (l) => log(l)
      });

      // Copy finished MP4 to public/videos/ for 100% instant native webview streaming
      const publicVideoPath = path.join(/* turbopackIgnore: true */ process.cwd(), "public", "videos", outputFileName);
      try {
        fs.copyFileSync(/* turbopackIgnore: true */ finalMp4Path, /* turbopackIgnore: true */ publicVideoPath);
      } catch (e) {
        console.warn("Failed to copy to public/videos:", e);
      }

      const finalStatus = {
        status: "success",
        progress: 100,
        videoPath: `/videos/${outputFileName}`,
        videoName: outputFileName,
        log: logs.join("\n")
      };
      fs.writeFileSync(/* turbopackIgnore: true */ statusPath, JSON.stringify(finalStatus, null, 2), "utf-8");

      // Save to library file
      const libraryPath = path.join(outputDir, "library.json");
      let library = [];
      if (fs.existsSync(/* turbopackIgnore: true */ libraryPath)) {
        try {
          library = JSON.parse(fs.readFileSync(/* turbopackIgnore: true */ libraryPath, "utf-8"));
        } catch {
          library = [];
        }
      }
      
      // Prevent duplicates by overwriting existing scanned entries of the same name
      const existingIndex = library.findIndex((item) => item.name === outputFileName);
      const newEntry = {
        id: existingIndex >= 0 ? library[existingIndex].id : Date.now().toString(),
        name: outputFileName,
        path: `/videos/${outputFileName}`,
        createdAt: new Date().toISOString(),
        genre,
        theme,
        duration: `${durationHours}:00:00`
      };
      
      if (existingIndex >= 0) {
        library[existingIndex] = newEntry;
      } else {
        library.unshift(newEntry);
      }
      fs.writeFileSync(/* turbopackIgnore: true */ libraryPath, JSON.stringify(library, null, 2), "utf-8");

    } catch (error) {
      log(`로컬 렌더링 오류: ${error.message}`);
      const errStatus = {
        status: "error",
        progress: 0,
        log: logs.join("\n") + `\nFatal Error: ${error.message}`
      };
      fs.writeFileSync(/* turbopackIgnore: true */ statusPath, JSON.stringify(errStatus, null, 2), "utf-8");
    }
  })();

  return NextResponse.json({
    success: true,
    message: "로컬 렌더링 작업을 시작했습니다."
  });
}
