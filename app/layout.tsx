import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./legacy-nav.css";
import "./auth.css";
import "./dashboard.css";
import "./tables.css";

export const metadata: Metadata = {
  title: "Publishers POS",
  description: "Books billing and inventory system",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
