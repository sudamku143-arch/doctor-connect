import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/Badge";
import { Card } from "@/components/Card";
import { getAiSession, urgencyTone } from "@/lib/api/ai";
import styles from "../../shared.module.css";

export default async function AiSessionDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { session, messages, totals } = await getAiSession(id);
  if (!session) notFound();

  return (
    <>
      <header>
        <Link href="/ai-sessions">← AI Sessions</Link>
        <h1 className={styles.title}>AI session</h1>
        <p className={styles.subtitle}>
          {session.patient?.profile?.full_name ?? "—"} · {session.language} ·{" "}
          {new Date(session.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
        </p>
      </header>

      <Card>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
          <Badge label={session.status} tone={session.status === "emergency" ? "danger" : "info"} />
          {session.urgency ? <Badge label={`urgency: ${session.urgency}`} tone={urgencyTone(session.urgency)} /> : null}
          <span>Specialist: {session.specialist ?? "—"}</span>
          <span>Turns: {session.turn_count}</span>
          <span>Shared with clinic: {session.shared_at ? "Yes" : "No"}</span>
          <span>
            LLM: {totals.calls} call(s), {totals.input.toLocaleString()} in / {totals.output.toLocaleString()} out tokens, ≈ $
            {totals.cost.toFixed(4)}
          </span>
        </div>
        {session.red_flags.length ? <p style={{ color: "var(--color-error-700, #a81e1e)" }}>Red flags: {session.red_flags.join(", ")}</p> : null}
        {session.specialist_reason ? <p>Reason: {session.specialist_reason}</p> : null}
      </Card>

      <Card>
        <h2 className={styles.sectionTitle}>Summary (for the doctor)</h2>
        <pre style={{ whiteSpace: "pre-wrap", fontSize: 13, margin: 0 }}>{JSON.stringify(session.summary, null, 2)}</pre>
      </Card>

      <Card>
        <h2 className={styles.sectionTitle}>Transcript</h2>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {messages.map((m) => (
            <div key={m.id} style={{ fontSize: 14 }}>
              <strong>{m.role === "patient" ? "Patient" : m.role === "ai" ? "AI" : "System"}:</strong>{" "}
              <span style={{ whiteSpace: "pre-wrap" }}>{m.content}</span>
            </div>
          ))}
        </div>
      </Card>
    </>
  );
}
