/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    unoptimized: true,
  },
  reactStrictMode: false,
  devIndicators: false,
  // This studio runs locally and reads user-created media at runtime. Never copy
  // generated media, OAuth tokens, or local environment files into a build bundle.
  outputFileTracingExcludes: {
    "/api/**/*": [
      "./.env*",
      "./tokens.json",
      "./output/**/*",
      "./public/audio/gemini-music/**/*",
      "./public/videos/Seoul_Lofi_*.mp4",
    ],
  },
};

export default nextConfig;
