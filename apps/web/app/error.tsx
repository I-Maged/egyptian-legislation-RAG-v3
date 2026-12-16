"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Diagnostics stay in the console; never show the raw message to visitors.
    console.error(error);
  }, [error]);

  return (
    <main className="shell" dir="rtl">
      <section className="chat-area">
        <div className="welcome">
          <div className="welcome-icon">§</div>
          <h1>تعذّر تحميل الصفحة</h1>
          <p>حدث خطأ غير متوقع. حاول مرة أخرى أو ارجع إلى المحادثة.</p>
          <div className="page-actions">
            <button type="button" onClick={() => reset()}>
              إعادة المحاولة
            </button>
            <Link href="/">العودة إلى المحادثة</Link>
          </div>
        </div>
      </section>
    </main>
  );
}
