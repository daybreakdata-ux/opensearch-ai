import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { ReactQueryProvider } from "./providers";
import { ThemeProvider } from "./theme";

const milling = localFont({
  src: "./assets/milling.otf",
  display: "swap",
});

export const metadata: Metadata = {
  title: "OpenSearch",
  description:
    "OpenSearch by Daybreak Digital — a personalised AI search engine that learns about you as you browse.",
  icons: {
    icon: "/logo.png",
  },
  manifest: "/manifest.webmanifest",
  openGraph: {
    title: "OpenSearch",
    description:
      "OpenSearch by Daybreak Digital — a personalised AI search engine that learns about you as you browse.",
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
        {/* Set the color mode from the browser default (or a saved choice)
            before first paint, so the page never flashes the wrong theme. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('opensearch-theme');if(t==='dark'||(!t&&window.matchMedia('(prefers-color-scheme: dark)').matches)){document.documentElement.classList.add('dark')}}catch(e){}})()`,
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
