import { MentionText } from "../Mentions";
import { useState } from "react";
import type { Ticket, Message } from "../../chat/types";
import { Card, Heading, Pill, Tabs, Table } from "./Layout";
export function Tickets({
  items,
  ticket,
  messages,
  select,
  open,
}: {
  items: Ticket[];
  ticket?: Ticket;
  messages: Message[];
  select: (id: string) => void;
  open: (id: string) => void;
}) {
  const [tab, setTab] = useState("Activity");
  if (!ticket)
    return <Heading title="Tickets" sub="Select a case in the inbox." />;
  const c = ticket,
    phases = [
      "New",
      "Assigned",
      "In progress",
      "Pending",
      "Resolved",
      "Closed",
    ];
  return (
    <>
      <small className="ws-kicker">Tickets / {c.ref}</small>
      <Heading title={c.subject} sub={c.customer + " · " + c.channel}>
        <select
          aria-label="Select ticket"
          value={c.id}
          onChange={(e) => select(e.target.value)}
        >
          {items.map((t) => (
            <option key={t.id} value={t.id}>
              {t.ref} · {t.subject}
            </option>
          ))}
        </select>
        <button className="primary" onClick={() => open(c.id)}>
          Open conversation ↗
        </button>
      </Heading>
      <div className="ws-lifecycle">
        {phases.map((p, i) => (
          <span
            key={p}
            className={
              i <=
              {
                New: 0,
                "In progress": 2,
                "Awaiting confirmation": 4,
                Closed: 5,
              }[c.status]
                ? "reached"
                : ""
            }
          >
            <b>{String(i + 1).padStart(2, "0")}</b>
            {p}
          </span>
        ))}
      </div>
      <div className="ws-columns">
        <Card title="Case overview" sub={c.subject}>
          <Pill>{c.status}</Pill>
          <div className="ws-facts">
            <span>
              Category<b>{c.category}</b>
            </span>
            <span>
              Linked conversations<b>1 · {c.channel}</b>
            </span>
            <span>
              Related incident<b>Not linked</b>
            </span>
          </div>
          <Tabs
            names={[
              "Activity",
              "Internal notes",
              "Service & job cards",
              "Attachments",
            ]}
            value={tab}
            select={setTab}
          />
          {["Activity", "Internal notes"].includes(tab) ? (
            <ol className="ws-timeline">
              {messages
                .filter((m) => tab === "Activity" || m.kind === "note")
                .slice()
                .reverse()
                .map((m) => (
                  <li key={m.id}>
                    <small>
                      {new Date(m.created_at).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </small>
                    <strong>
                      {m.kind === "note" ? "Private note added" : "Message"} ·{" "}
                      {m.author}
                    </strong>
                    <p>
                      {m.kind === "rider" ? (
                        m.body
                      ) : (
                        <MentionText text={m.body} />
                      )}
                    </p>
                  </li>
                ))}
              {tab === "Internal notes" &&
                !messages.some((m) => m.kind === "note") && (
                  <li>No internal notes.</li>
                )}
            </ol>
          ) : (
            <p>No linked {tab.toLowerCase()}.</p>
          )}
        </Card>
        <div className="ws-stack">
          <Card title="Ownership & SLA">
            <Table
              columns={["Field", "Value"]}
              rows={[
                ["Owner", c.owner || "Unassigned"],
                ["Team", "Customer care"],
                ["Escalation level", "L1"],
              ]}
            />
            <div className="ws-callout">
              <small>NEXT RESPONSE DUE</small>
              <b>SLA policy pending</b>
            </div>
          </Card>
          <Card title="Bring in technical support">
            <p>L1 retains customer communication.</p>
            <button onClick={() => open(c.id)}>Open case for handoff ↗</button>
          </Card>
          <Card title="Resolve, then confirm with the rider">
            <p>Agent summary → Customer confirmation → Closed</p>
          </Card>
        </div>
      </div>
    </>
  );
}
