import { NextResponse } from "next/server";
import {
  publicProject,
  readMusicProject,
  reserveMusicJob,
  resetActiveMusicJob,
  resetMusicProject,
  unlockMusicTrack,
  updateMusicJob
} from "../../../../utils/gemini-music-server";

export const runtime = "nodejs";

function json(body, status = 200) {
  return NextResponse.json(body, { status });
}
export async function GET() {
  return json({ success: true, project: publicProject(readMusicProject()) });
}

export async function POST(request) {
  try {
    const body = await request.json();
    if (body.action === "reserve") {
      const job = reserveMusicJob(body);
      return json({ success: true, job: { ...job, jobToken: undefined } });
    }
    if (body.action === "status") {
      const job = updateMusicJob(body);
      return json({ success: true, job: { ...job, jobToken: undefined } });
    }
    if (body.action === "reset_bridge") {
      const result = resetActiveMusicJob();
      return json({ success: true, trackNum: result.trackNum, project: publicProject(result.project) });
    }
    if (body.action === "unlock_track") {
      const result = unlockMusicTrack(body.trackNum);
      return json({ success: true, unlocked: result.unlocked, project: publicProject(result.project) });
    }
    if (body.action === "reset") {
      const result = resetMusicProject();
      return json({ success: true, ...result, project: publicProject(result.project) });
    }
    return json({ success: false, error: "지원하지 않는 작업입니다." }, 400);
  } catch (error) {
    return json({ success: false, error: error.message }, error.status || 500);
  }
}
