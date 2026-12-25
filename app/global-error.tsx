"use client";

/**
 * The last resort: shown when the site's own frame (header, footer, layout)
 * fails to render. It cannot use the site's components or styles, so it is
 * plain HTML with the one thing that matters, the phone number.
 */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en-CA">
      <body style={{ margin: 0, fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif", background: "#ffffff", color: "#111827" }}>
        <main style={{ maxWidth: 520, margin: "0 auto", padding: "96px 24px", textAlign: "center" }}>
          <h1 style={{ fontSize: 28, lineHeight: 1.2, margin: 0 }}>Prestige View Services</h1>
          <p style={{ fontSize: 18, marginTop: 16 }}>Our website is having a problem right now. It is on our side, not yours.</p>
          <p style={{ fontSize: 18, marginTop: 8 }}>Call us and we will take your request by phone.</p>
          <p style={{ marginTop: 28 }}>
            <a href="tel:+16133345858" style={{ display: "inline-block", padding: "14px 22px", borderRadius: 10, background: "#111827", color: "#ffffff", fontWeight: 600, textDecoration: "none", fontSize: 18 }}>
              Call (613) 334-5858
            </a>
          </p>
          <p style={{ marginTop: 20 }}>
            <button type="button" onClick={() => reset()} style={{ background: "none", border: 0, color: "#374151", textDecoration: "underline", fontSize: 16, cursor: "pointer" }}>
              Try again
            </button>
          </p>
        </main>
      </body>
    </html>
  );
}
