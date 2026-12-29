import type { Metadata, Viewport } from "next";
import { DM_Sans } from "next/font/google";
import "./globals.css";

const dmSans = DM_Sans({ subsets: ["latin", "latin-ext"], style: ["normal", "italic"] });

export const metadata: Metadata = {
  title: { default: "Concierge", template: "%s – Concierge" },
  description: "Video calls that explain themselves: live cards, captions and notes as you talk.",
};

export const viewport: Viewport = { themeColor: "#232d3f", viewportFit: "cover", interactiveWidget: "resizes-content" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={dmSans.className}>
      <body>{children}</body>
    </html>
  );
}
