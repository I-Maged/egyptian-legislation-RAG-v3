import type { Metadata } from "next";
import Navbar, { NavbarProvider } from "./components/navbar";
import Sidebar from "./components/sidebar";
import { UserProvider } from "./components/user-provider";
import "./styles/base.css";
import "./styles/layout.css";
import "./styles/chat.css";
import "./styles/workspace.css";
import "./styles/sidebar.css";
import "./styles/chat-responsive.css";
import "./styles/admin.css";
import "./styles/auth.css";
import "./styles/admin-responsive.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://egyptian-legislation-rag.vercel.app"),
  title: "المساعد القانوني المصري",
  description: "مساعد قانوني تجريبي للتشريعات المصرية",
  openGraph: {
    type: "website",
    url: "/",
    siteName: "المساعد القانوني المصري",
    locale: "ar_EG",
    title: "المساعد القانوني المصري",
    description: "مساعد قانوني تجريبي للتشريعات المصرية",
    images: [
      {
        url: "/og.png",
        width: 1200,
        height: 630,
        alt: "Arabic legal assistant answer with cited Egyptian law articles",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "المساعد القانوني المصري",
    description: "مساعد قانوني تجريبي للتشريعات المصرية",
    images: [
      {
        url: "/og.png",
        alt: "Arabic legal assistant answer with cited Egyptian law articles",
      },
    ],
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ar" dir="rtl">
      <body>
        <UserProvider>
          <NavbarProvider>
            <div className="app-frame">
              <Sidebar />
              <div className="app-main">
                <Navbar />
                {children}
              </div>
            </div>
          </NavbarProvider>
        </UserProvider>
      </body>
    </html>
  );
}
