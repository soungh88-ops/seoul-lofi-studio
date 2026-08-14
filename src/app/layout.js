import "./globals.css";
import { Providers } from "./providers";

export const metadata = {
  title: "Seoul Lofi Reverie Studio 🌙",
  description: "Automated K-Aesthetic & Hybrid Video Generator and YouTube Uploader",
};

export default function RootLayout({ children }) {
  return (
    <html lang="ko" suppressHydrationWarning>
      <head>
        <link rel="icon" href="/favicon.ico" />
      </head>
      <body suppressHydrationWarning>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
