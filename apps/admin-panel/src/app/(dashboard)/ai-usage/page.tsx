import Link from "next/link";
import { Card } from "@/components/Card";
import { StatCard } from "@/components/StatCard";
import { Table } from "@/components/Table";
import { getDailyAiUsage, listAiSessions } from "@/lib/api/ai";
import styles from "../shared.module.css";

export default async function AiUsagePage() {
  const [days, emergencies] = await Promise.all([getDailyAiUsage(30), listAiSessions({ emergencyOnly: true })]);
  const total = days.reduce(
    (acc, d) => ({ cost: acc.cost + d.costUsd, sessions: acc.sessions + d.sessions, calls: acc.calls + d.calls }),
    { cost: 0, sessions: 0, calls: 0 },
  );

  return (
    <>
      <header>
        <h1 className={styles.title}>AI Usage &amp; Safety</h1>
        <p className={styles.subtitle}>
          Last 30 days. Cost is an estimate from token counts × the per-token prices set on the backend (AI_PRICE_* env vars).
        </p>
      </header>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 16 }}>
        <StatCard label="AI sessions (30d)" value={String(total.sessions)} />
        <StatCard label="LLM calls (30d)" value={String(total.calls)} />
        <StatCard label="Approx. cost (30d)" value={`$${total.cost.toFixed(2)}`} />
        <StatCard label="Emergency sessions (recent)" value={String(emergencies.length)} />
      </div>

      <Card>
        <h2 className={styles.sectionTitle}>Daily token usage</h2>
        <Table
          headers={["Day (IST)", "Sessions", "LLM calls", "Input tokens", "Output tokens", "Approx. cost (USD)"]}
          isEmpty={days.length === 0}
          emptyMessage="No AI usage yet."
        >
          {days.map((d) => (
            <tr key={d.day}>
              <td>{d.day}</td>
              <td>{d.sessions}</td>
              <td>{d.calls}</td>
              <td>{d.inputTokens.toLocaleString()}</td>
              <td>{d.outputTokens.toLocaleString()}</td>
              <td>${d.costUsd.toFixed(4)}</td>
            </tr>
          ))}
        </Table>
      </Card>

      <Card>
        <h2 className={styles.sectionTitle}>Emergency / red-flag log</h2>
        <Table
          headers={["When (IST)", "Patient", "Language", "Red flags", ""]}
          isEmpty={emergencies.length === 0}
          emptyMessage="No emergency sessions."
        >
          {emergencies.map((s) => (
            <tr key={s.id}>
              <td>{new Date(s.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</td>
              <td>{s.patient?.profile?.full_name ?? "—"}</td>
              <td>{s.language}</td>
              <td>{s.red_flags.join(", ") || "—"}</td>
              <td>
                <Link href={`/ai-sessions/${s.id}`}>View</Link>
              </td>
            </tr>
          ))}
        </Table>
      </Card>
    </>
  );
}
