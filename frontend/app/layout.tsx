import type { Metadata, Viewport } from "next";
import "./legacy.css";
import "./theme.css";

export const metadata: Metadata = {
  title: "شؤون الامتحانات | جامعة أسيوط التكنولوجية الدولية",
  description:
    "نظام توزيع اللجان والمراقبات على المعيدين والمدرسين المساعدين وأعضاء هيئة التدريس بعدالة في عدد اللجان والساعات.",
  icons: {
    icon: [{ url: "/assets/aitu-icon.png", type: "image/png" }],
    apple: [{ url: "/assets/aitu-icon.png" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#0f3f9e",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ar" dir="rtl">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=Inter:wght@500;600;700&family=Readex+Pro:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        {children}
      </body>
    </html>
  );
}
