import type { Metadata } from "next";
import { Suspense } from "react";
import "./globals.css";
import Providers from "./providers";
import Navbar from "@/components/ui/Navbar";

export const metadata: Metadata = {
  title: "Instaclone",
  description: "Yüksek performanslı sosyal medya ve anlık mesajlaşma platformu",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="tr">
      <body className="font-sans bg-gray-50 dark:bg-gray-950 min-h-screen">
        <Providers>
          <Suspense fallback={<div className="h-14 md:w-60" />}>
            <Navbar />
          </Suspense>
          <main className="pt-14 md:pt-4 pb-20 md:pb-6 md:pl-60 lg:pl-64 min-h-screen transition-all">
            {children}
          </main>
        </Providers>
      </body>
    </html>
  );
}
