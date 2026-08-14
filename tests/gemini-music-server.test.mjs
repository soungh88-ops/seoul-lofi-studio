import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const originalCwd = process.cwd();
const isolatedProject = fs.mkdtempSync(path.join(os.tmpdir(), "seoul-lofi-music-test-"));
process.chdir(isolatedProject);

const server = await import(new URL("../src/utils/gemini-music-server.js", import.meta.url));

test.after(() => {
  process.chdir(originalCwd);
  const resolved = path.resolve(isolatedProject);
  const tempRoot = path.resolve(os.tmpdir());
  assert.ok(resolved.startsWith(`${tempRoot}${path.sep}`));
  assert.match(path.basename(resolved), /^seoul-lofi-music-test-/);
  fs.rmSync(resolved, { recursive: true, force: true });
});

test("locks a track, rejects mismatches, renames the actual file, replaces it, and cleans the project", () => {
  const project = server.readMusicProject();
  assert.ok(project.id.startsWith("music_"));

  const title = "Track 01: Current Project Study Rain";
  const prompt = "locked music prompt";
  const firstJob = {
    trackNum: 1,
    jobId: "job-one",
    jobToken: "secret-one",
    title,
    prompt,
    targetFileName: "ignored.mp3"
  };
  const reserved = server.reserveMusicJob(firstJob);
  assert.equal(reserved.status, "queued");
  assert.equal(reserved.locked, true);

  assert.throws(
    () => server.reserveMusicJob({ ...firstJob, jobId: "job-changed", title: "Different title" }),
    /이미 잠긴 트랙의 제목이나 프롬프트는 변경할 수 없습니다/
  );

  assert.throws(
    () => server.saveImportedMusic({
      ...firstJob,
      jobToken: "wrong-secret",
      originalName: "Gemini_Random_Name.mp3",
      mimeType: "audio/mpeg",
      duration: 180,
      buffer: Buffer.alloc(64 * 1024, 1)
    }),
    /잘못된 작업 파일/
  );

  const firstTrack = server.saveImportedMusic({
    ...firstJob,
    originalName: "Gemini_Random_Name.mp3",
    mimeType: "audio/mpeg",
    duration: 180,
    buffer: Buffer.alloc(64 * 1024, 1)
  });
  assert.equal(firstTrack.name, "Track_01_Current_Project_Study_Rain.mp3");
  assert.equal(firstTrack.trackNum, 1);
  assert.ok(fs.existsSync(path.join(isolatedProject, "public", "audio", firstTrack.fileName)));

  const secondJob = server.reserveMusicJob({
    ...firstJob,
    jobId: "job-two",
    jobToken: "secret-two"
  });
  assert.equal(secondJob.attempt, 2);
  const replacement = server.saveImportedMusic({
    ...firstJob,
    jobId: "job-two",
    jobToken: "secret-two",
    originalName: "renamed-by-gemini.wav",
    mimeType: "audio/wav",
    duration: 181,
    buffer: Buffer.alloc(96 * 1024, 2)
  });
  assert.equal(replacement.name, "Track_01_Current_Project_Study_Rain.wav");
  assert.equal(Object.keys(server.readTrackManifest()).length, 1);
  assert.ok(!fs.existsSync(path.join(isolatedProject, "public", "audio", firstTrack.fileName)));

  server.reserveMusicJob({
    trackNum: 2,
    jobId: "active-two",
    jobToken: "active-secret",
    title: "Track 02: Locked Track",
    prompt: "second prompt",
    targetFileName: "Track_02_Locked_Track.mp3"
  });
  const thirdJob = server.reserveMusicJob({
    trackNum: 3,
    jobId: "must-not-be-blocked",
    jobToken: "third-secret",
    title: "Track 03: Continue",
    prompt: "third prompt",
    targetFileName: "Track_03_Continue.mp3"
  });
  assert.equal(thirdJob.status, "queued");
  assert.equal(server.readMusicProject().jobs["2"].status, "skipped");
  const ignoredLateStatus = server.updateMusicJob({
    trackNum: 2,
    jobId: "active-two",
    jobToken: "active-secret",
    status: "generating"
  });
  assert.equal(ignoredLateStatus.status, "skipped");

  const reset = server.resetMusicProject();
  assert.notEqual(reset.project.id, project.id);
  assert.deepEqual(server.readTrackManifest(), {});
  assert.equal(fs.existsSync(path.join(isolatedProject, "public", "audio", "gemini-music", project.id)), false);
});

test("extension manifest is limited to Gemini and the local studio", () => {
  const manifestPath = new URL("../extension/manifest.json", import.meta.url);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.host_permissions.includes("https://gemini.google.com/*"));
  assert.ok(manifest.host_permissions.includes("http://localhost:8080/*"));
  assert.equal(manifest.host_permissions.some((permission) => permission.includes("chatgpt.com")), false);
});
