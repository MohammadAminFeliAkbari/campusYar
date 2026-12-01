import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import "./portal.css";
import "./portal.css";
import "@fontsource/vazirmatn/400.css";
import "@fontsource/vazirmatn/500.css";
import "@fontsource/vazirmatn/600.css";
import "@fontsource/vazirmatn/700.css";
import { QueryProvider } from "@/components/query-provider";

export const metadata: Metadata = {
  title: "CampusYar | مدیریت نگهداشت دانشگاه",
  description: "سامانه هوشمند مدیریت درخواست‌های نگهداشت دانشگاه",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fa" dir="rtl" className="h-full antialiased">
      <body className="min-h-full flex flex-col"><QueryProvider>{children}</QueryProvider></body>
    </html>
  );
}
