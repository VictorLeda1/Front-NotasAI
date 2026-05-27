import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Upload Project",
  description: "Recreated upload project screen",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
