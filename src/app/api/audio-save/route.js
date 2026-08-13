import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import {
  buildTrackFileName,
  extensionForAudio,
  normalizeTrackNumber
} from "../../../utils/gemini-music-server";

const MANIFEST_PATH = path.join(process.cwd(), "output", "custom_tracks_manifest.json");
const AUDIO_DIR = path.join(process.cwd(), "public", "audio");

function ensureDirs() {
  const outputDir = path.join(process.cwd(), "output");
  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });
  if (!fs.existsSync(AUDIO_DIR)) fs.mkdirSync(AUDIO_DIR, { recursive: true });
}

function readManifest() {
  ensureDirs();
  if (fs.existsSync(MANIFEST_PATH)) {
    try {
      const content = fs.readFileSync(MANIFEST_PATH, "utf-8");
      return JSON.parse(content);
    } catch (e) {
      return {};
    }
  }
  return {};
}

function writeManifest(data) {
  ensureDirs();
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(data, null, 2), "utf-8");
}

function readMp3Duration(filePath) {
  try {
    const data = fs.readFileSync(filePath);
    const mpeg1Layer3Bitrates = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
    const mpeg2Layer3Bitrates = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
    const sampleRates = {
      3: [44100, 48000, 32000],
      2: [22050, 24000, 16000],
      0: [11025, 12000, 8000]
    };
    let offset = 0;
    let seconds = 0;
    let frames = 0;
    while (offset + 4 <= data.length) {
      const header = data.readUInt32BE(offset);
      if ((header >>> 21) !== 0x7ff) { offset += 1; continue; }
      const versionBits = (header >>> 19) & 3;
      const layerBits = (header >>> 17) & 3;
      const bitrateIndex = (header >>> 12) & 15;
      const sampleRateIndex = (header >>> 10) & 3;
      const padding = (header >>> 9) & 1;
      if (versionBits === 1 || layerBits !== 1 || bitrateIndex === 0 || bitrateIndex === 15 || sampleRateIndex === 3) {
        offset += 1;
        continue;
      }
      const isMpeg1 = versionBits === 3;
      const bitrate = (isMpeg1 ? mpeg1Layer3Bitrates : mpeg2Layer3Bitrates)[bitrateIndex] * 1000;
      const sampleRate = sampleRates[versionBits][sampleRateIndex];
      const samplesPerFrame = isMpeg1 ? 1152 : 576;
      const frameLength = Math.floor((isMpeg1 ? 144 : 72) * bitrate / sampleRate) + padding;
      seconds += samplesPerFrame / sampleRate;
      frames += 1;
      offset += frameLength;
    }
    return frames > 0 ? seconds : 0;
  } catch {
    return 0;
  }
}

export async function GET() {
  const manifest = readManifest();
  const tracks = Object.fromEntries(Object.entries(manifest).map(([trackNum, track]) => {
    const filePath = path.resolve(AUDIO_DIR, track.fileName || "");
    const insideAudioDir = filePath.startsWith(`${path.resolve(AUDIO_DIR)}${path.sep}`);
    const measuredDuration = insideAudioDir && path.extname(filePath).toLowerCase() === ".mp3"
      ? readMp3Duration(filePath)
      : 0;
    return [trackNum, { ...track, duration: measuredDuration || Number(track.duration) || 0 }];
  }));
  return NextResponse.json({ success: true, tracks });
}

export async function POST(request) {
  try {
    ensureDirs();
    const body = await request.json();
    const { trackNum, name, base64Data, duration, title, prompt } = body;

    if (!trackNum || !name || !base64Data) {
      return NextResponse.json({ error: "Missing trackNum, name, or base64Data" }, { status: 400 });
    }

    const normalizedTrackNum = normalizeTrackNumber(trackNum);
    const numStr = String(normalizedTrackNum).padStart(2, "0");
    const ext = extensionForAudio(name, String(base64Data).match(/^data:([^;]+);base64,/)?.[1]);
    const fallbackTitle = String(name).replace(/\.[^.]+$/, "");
    const fileName = buildTrackFileName(normalizedTrackNum, title || fallbackTitle, ext);
    const filePath = path.join(AUDIO_DIR, fileName);

    // Strip Base64 prefix
    const base64Clean = base64Data.replace(/^data:[^;]+;base64,/, "");
    const buffer = Buffer.from(base64Clean, "base64");
    if (buffer.length < 1024) {
      return NextResponse.json({ error: "Audio file is empty or damaged." }, { status: 422 });
    }

    const manifest = readManifest();
    const previous = manifest[String(normalizedTrackNum)];
    if (previous?.fileName) {
      const previousPath = path.resolve(AUDIO_DIR, previous.fileName);
      const audioRoot = path.resolve(AUDIO_DIR);
      if (previousPath.startsWith(`${audioRoot}${path.sep}`) && fs.existsSync(previousPath)) {
        fs.unlinkSync(previousPath);
      }
    }

    fs.writeFileSync(filePath, buffer);

    const publicUrl = `/audio/${fileName}`;
    manifest[String(normalizedTrackNum)] = {
      name: fileName,
      fileName: fileName,
      url: publicUrl,
      duration: duration || 180,
      size: buffer.length,
      source: "manual-upload",
      trackNum: normalizedTrackNum,
      title: title || fallbackTitle,
      prompt: prompt || "",
      savedAt: new Date().toISOString()
    };
    writeManifest(manifest);

    return NextResponse.json({
      success: true,
      message: `Track ${numStr} saved to disk!`,
      track: manifest[String(normalizedTrackNum)]
    });
  } catch (error) {
    console.error("Failed to save audio to disk:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE(request) {
  try {
    const { searchParams } = new URL(request.url);
    const trackNum = searchParams.get("trackNum");

    if (!trackNum) {
      return NextResponse.json({ error: "Missing trackNum" }, { status: 400 });
    }

    const normalizedTrackNum = normalizeTrackNumber(trackNum);
    const manifest = readManifest();
    if (manifest[String(normalizedTrackNum)]) {
      const fileName = manifest[String(normalizedTrackNum)].fileName;
      if (fileName) {
        const filePath = path.resolve(AUDIO_DIR, fileName);
        const audioRoot = path.resolve(AUDIO_DIR);
        if (filePath.startsWith(`${audioRoot}${path.sep}`) && fs.existsSync(filePath)) {
          try { fs.unlinkSync(filePath); } catch (e) {}
        }
      }
      delete manifest[String(normalizedTrackNum)];
      writeManifest(manifest);
    }

    return NextResponse.json({ success: true, message: `Track ${normalizedTrackNum} deleted from disk.` });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
