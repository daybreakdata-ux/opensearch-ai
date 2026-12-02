import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { ReactQueryProvider } from "./providers";
import { ThemeProvider } from "./theme";

const milling = localFont({
  src: "./assets/milling.otf",
  display: "swap",
});

// Prevent pinch/page zoom (Justin's 2026-12-01 ~22:30 CST request):
// the app is a fixed mobile-style layout, so the viewport is locked
// to scale 1 with user scaling off.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export const metadata: Metadata = {
  title: "Orion",
  description:
    "Orion by Daybreak Digital — a personalised AI search engine that learns about you as you browse.",
  icons: {
    icon: "/logo.png",
  },
  manifest: "/manifest.webmanifest",
  openGraph: {
    title: "Orion",
    description:
      "Orion by Daybreak Digital — a personalised AI search engine that learns about you as you browse.",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Set the color mode (dark by default, or a saved choice) before
            first paint, so the page never flashes the wrong theme. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('opensearch-theme');if(t==='dark'||!t){document.documentElement.classList.add('dark')}}catch(e){}})()`,
          }}
        />
      </head>
      <body className={milling.className}>
        <ThemeProvider>
          <ReactQueryProvider>
            {children}
          </ReactQueryProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
