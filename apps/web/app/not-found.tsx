import Link from "next/link";

export default function NotFound() {
  return (
    <main className="shell" dir="rtl">
      <section className="chat-area">
        <div className="welcome">
          <div className="welcome-icon">§</div>
          <h1>الصفحة غير موجودة</h1>
          <p>لم نعثر على الصفحة المطلوبة.</p>
          <div className="page-actions">
            <Link href="/">العودة إلى المحادثة</Link>
          </div>
        </div>
      </section>
    </main>
  );
}
