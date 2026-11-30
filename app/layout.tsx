import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { ReactQueryProvider } from "./providers";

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
    <html lang="en">
      <body className={milling.className}>
        <ReactQueryProvider>
          {children}
        </ReactQueryProvider>
      </body>
    </html>
  );
}
