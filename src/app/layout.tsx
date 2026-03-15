import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";

import { Toaster } from "@/components/ui/toaster";
import { ToastProviderContext } from "@/components/ui/use-toast";
import { APP_META } from "@/config/appMeta";

import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: `${APP_META.serviceNameKo} | ${APP_META.serviceNameEn}`,
  description: APP_META.shortTagline,
  icons: {
    icon: "/brand/icon-app-v2.png",
    apple: "/brand/icon-app-v2.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
        <ToastProviderContext>
          {children}
          <Toaster />
        </ToastProviderContext>
        <footer className="border-t border-zinc-100 py-4 text-center text-xs text-zinc-400">
          <div>{APP_META.serviceNameEn} {APP_META.version}</div>
          <div className="mt-1">· {APP_META.serviceNameKo}는 참고용 서비스이며, 실제 청약 시 청약홈을 통해 직접 확인하세요.</div>
        </footer>
      </body>
    </html>
  );
}
