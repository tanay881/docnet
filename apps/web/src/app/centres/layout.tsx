import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Diagnostic centres | DocNet",
  description:
    "Explore participating diagnostic centres and the doctors listed at each location.",
};

export default function CentresLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
