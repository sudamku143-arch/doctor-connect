import Link from "next/link";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { Table } from "@/components/Table";
import { listAiSessions, urgencyTone } from "@/lib/api/ai";
import styles from "../shared.module.css";

const URGENCIES = ["emergency", "today", "routine", "unknown"];
const LANGUAGES = [
  { code: "or", label: "Odia" },
  { code: "hi", label: "Hindi" },
  { code: "hinglish", label: "Hinglish" },
  { code: "en", label: "English" },
];

export default async function AiSessionsPage({
  searchParams,
}: {
  searchParams: Promise<{ urgency?: string; language?: string; date?: string; emergency?: string }>;
}) {
  const params = await searchParams;
  const sessions = await listAiSessions({
    urgency: params.urgency || undefined,
    language: params.language || undefined,
    date: params.date || undefined,
    emergencyOnly: params.emergency === "1",
  });

  return (
    <>
      <header>
        <h1 className={styles.title}>AI Sessions</h1>
        <p className={styles.subtitle}>{sessions.length} session(s) (most recent 200)</p>
      </header>

      <Card>
        <form className={styles.filterRow}>
          <select name="urgency" defaultValue={params.urgency ?? ""} className={styles.filterSelect}>
            <option value="">All urgencies</option>
            {URGENCIES.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
          <select name="language" defaultValue={params.language ?? ""} className={styles.filterSelect}>
            <option value="">All languages</option>
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
          <input type="date" name="date" defaultValue={params.date ?? ""} className={styles.searchInput} />
          <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 14 }}>
            <input type="checkbox" name="emergency" value="1" defaultChecked={params.emergency === "1"} />
            Emergencies / red flags only
          </label>
          <Button type="submit" variant="secondary">
            Filter
          </Button>
        </form>
      </Card>

      <Card>
        <Table
          headers={["Started (IST)", "Patient", "Language", "Status", "Urgency", "Specialist", "Red flags", "Turns", "Shared", ""]}
          isEmpty={sessions.length === 0}
          emptyMessage="No AI sessions found."
        >
          {sessions.map((s) => (
            <tr key={s.id}>
              <td>{new Date(s.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</td>
              <td>{s.patient?.profile?.full_name ?? "—"}</td>
              <td>{s.language}</td>
              <td>
                <Badge label={s.status} tone={s.status === "emergency" ? "danger" : s.status === "completed" ? "success" : "info"} />
              </td>
              <td>{s.urgency ? <Badge label={s.urgency} tone={urgencyTone(s.urgency)} /> : "—"}</td>
              <td>{s.specialist ?? "—"}</td>
              <td>{s.red_flags.length ? s.red_flags.join(", ") : "—"}</td>
              <td>{s.turn_count}</td>
              <td>{s.shared_at ? "Yes" : "No"}</td>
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
