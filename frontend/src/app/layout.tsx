import type { Metadata } from "next";
import { LanguageProvider } from "@/components/LanguageProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "AI Guru — Hey Little Explorer!",
  description:
    "A playful, magical learning companion for curious little explorers.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col font-sans selection:bg-[#ffe89e] selection:text-[#2d2654]">
        <LanguageProvider>{children}</LanguageProvider>
      </body>
    </html>
  );
}
