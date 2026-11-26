import type { Metadata, Viewport } from "next";
import { Geologica } from "next/font/google";
import { AppShell } from "@/components/shell/app-shell";
import "./globals.css";

// cyrillic-ext carries the Kazakh letters (Ә Ғ Қ Ң Ө Ү Һ).
const geologica = Geologica({
  variable: "--font-geologica",
  subsets: ["latin", "cyrillic", "cyrillic-ext"],
});

export const metadata: Metadata = {
  title: { default: "SAPAR", template: "%s · SAPAR" },
  description: "Планирует поездку на машине по Казахстану и перестраивает её без интернета.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#07111f",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ru" className={`${geologica.variable} antialiased`}>
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
