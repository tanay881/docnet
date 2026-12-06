import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@/styles/globals.css";

export const metadata: Metadata = {
  title: "DocNet — Find your doctor, close to home",
  description:
    "Discover local doctors and arrange an appointment through a participating diagnostic centre in Howrah, West Bengal.",
  applicationName: "DocNet",
  metadataBase: new URL("https://docnet.in"),
  openGraph: {
    title: "DocNet — Find your doctor, close to home",
    description:
      "Discover local doctors and arrange an appointment through a participating diagnostic centre in Howrah, West Bengal.",
    siteName: "DocNet",
    type: "website",
    locale: "en_IN",
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-IN">
      <body>{children}</body>
    </html>
  );
}
