# Seoul Lofi Studio

로컬에서 음악 트랙 관리, 영상 렌더링, 쇼츠 생성, YouTube 업로드를 처리하는 Next.js 스튜디오입니다.

## 실행

```powershell
npm install
npm run dev
```

브라우저에서 `http://localhost:8080`을 엽니다.

## 필수 로컬 도구

- Node.js
- FFmpeg 및 FFprobe
- Gemini 음악 브리지 Chrome 확장 프로그램: `extension/`

## 데이터 보존

생성된 음악, 영상, 작업 상태와 로그인 토큰은 로컬 전용이며 Git에 올리지 않습니다.

- 음악: `public/audio/`
- 영상: `public/videos/`, `output/`
- 작업 상태: `output/`
- 인증 정보: `.env.local`, `tokens.json`

렌더링은 현재 트랙 목록에 실제로 저장된 음악만 사용합니다. 누락된 트랙을 예전 파일이나 샘플 음악으로 자동 대체하지 않습니다.
