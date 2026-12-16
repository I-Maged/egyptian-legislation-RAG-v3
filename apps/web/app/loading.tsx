export default function Loading() {
  return (
    <main className="shell" dir="rtl">
      <section className="chat-area">
        <div className="welcome">
          <div className="welcome-icon">§</div>
          <p>جارٍ تحميل المحادثة...</p>
          <div className="typing" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
        </div>
      </section>
    </main>
  );
}
