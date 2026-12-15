import { useState } from "react";
import { Card, Heading, Pill } from "./Layout";
import type { Ticket } from "../../chat/types";
const library = [
  {
    name: "Charging session not starting",
    code: "CHG-04",
    revision: "2.3",
    scope: "T30 · Firmware 1.8+",
    date: "14 Nov 2026",
    steps: [
      "Confirm the selected vehicle and verified ownership.",
      "Review charger connection, freshness, and recorded fault context.",
      "Follow the approved procedure or route to the technical team.",
    ],
    reply:
      "Thanks for sharing the charger display. I’m reviewing the charging information for your T30. I’ll confirm the next steps with our technical team and keep you updated here.",
  },
  {
    name: "Understanding charge indicators",
    code: "CHG-02",
    revision: "1.7",
    scope: "T30 · All variants",
    date: "06 Nov 2026",
    steps: [
      "Record the colour and pattern shown on the display.",
      "Confirm when the indicator changed.",
      "Ask the technical team to review the observation.",
    ],
    reply:
      "Could you share the colour and pattern on the charger display and when it changed?",
  },
  {
    name: "Booking a service inspection",
    code: "SRV-01",
    revision: "3.1",
    scope: "All models",
    date: "20 Nov 2026",
    steps: [
      "Confirm the service location.",
      "Record the rider’s preferred appointment time.",
      "Ask service operations to confirm availability.",
    ],
    reply: "Which service location and appointment time would work for you?",
  },
  {
    name: "App pairing",
    code: "APP-02",
    revision: "1.0",
    scope: "T30 · Mobile app",
    date: "18 Nov 2026",
    steps: [
      "Ask which phone model and app version the rider uses.",
      "Record the exact error and the step where pairing stops.",
    ],
    reply:
      "Which phone model and app version are you using, and what message appears when pairing stops?",
  },
];
export function Knowledge({
  ticket,
  insert,
}: {
  ticket?: Ticket;
  insert: (s: string) => void;
}) {
  const [query, setQuery] = useState(""),
    [model, setModel] = useState("T30"),
    [index, setIndex] = useState(0),
    [editing, setEditing] = useState(false),
    [draft, setDraft] = useState(library[0].reply),
    [saved, setSaved] = useState(false);
  const doc = library[index],
    hits = library.filter(
      (d, i) =>
        (query.trim() || i < 3) &&
        (model !== "All models only" || d.scope === "All models") &&
        [d.name, d.code].join(" ").toLowerCase().includes(query.toLowerCase()),
    );
  function select(i: number) {
    setIndex(i);
    setDraft(library[i].reply);
    setEditing(false);
  }
  return (
    <>
      <Heading title="Knowledge" sub="Trusted sources. Thoughtful answers.">
        <button onClick={() => setSaved(!saved)}>Saved replies</button>
      </Heading>
      {saved && (
        <Card title="Saved replies">
          {library.map((d, i) => (
            <button
              key={d.code}
              onClick={() => {
                select(i);
                setSaved(false);
              }}
            >
              {d.name}
            </button>
          ))}
        </Card>
      )}
      <div className="ws-search">
        <input
          aria-label="Search knowledge base"
          placeholder="Search SOPs, charging or app pairing"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select
          aria-label="Vehicle model"
          value={model}
          onChange={(e) => setModel(e.target.value)}
        >
          <option>T30</option>
          <option>All models only</option>
        </select>
        <Pill>Approved only</Pill>
      </div>
      <div className="ws-library">
        <Card
          title={hits.length + " relevant sources"}
          sub="Scoped to your role & selected vehicle"
        >
          {hits.map((d) => (
            <button
              className="ws-source"
              aria-pressed={d === doc}
              key={d.code}
              onClick={() => select(library.indexOf(d))}
            >
              <b>{d.name}</b>
              <span>
                SOP {d.code} · v{d.revision}
              </span>
              <small>
                {d.scope} · Updated {d.date}
              </small>
            </button>
          ))}
          {!hits.length && <p>No matching sources.</p>}
          <div className="ws-callout">
            <b>Evidence first. Always.</b>
            <p>Search for an approved source or ask a specialist.</p>
          </div>
        </Card>
        <div className="ws-stack">
          <Card
            title={doc.name}
            sub={
              doc.code +
              " · Revision " +
              doc.revision +
              " · Effective " +
              doc.date +
              " · Owner: Service engineering"
            }
          >
            <Pill>Approved source · Sample</Pill>
            <h3>Initial information checklist</h3>
            <ol>
              {doc.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
            <p className="ws-callout">
              Do not infer a diagnosis from a stale or incomplete snapshot.
            </p>
          </Card>
          <Card
            title="Review suggested answer"
            sub={
              ticket
                ? ticket.ref + " · " + ticket.customer + " · " + ticket.channel
                : "Select a case in the inbox to insert a reply."
            }
          >
            <Pill>Not sent</Pill>
            {editing ? (
              <textarea
                aria-label="Edit suggested answer"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
            ) : (
              <blockquote>{draft || "Draft discarded."}</blockquote>
            )}
            <small>
              Source: {doc.code} v{doc.revision} · Information checklist
            </small>
            <div className="ws-actions">
              <button
                onClick={() => {
                  setDraft("");
                  setEditing(false);
                }}
              >
                Discard
              </button>
              <button onClick={() => setEditing(!editing)}>
                {editing ? "Finish editing" : "Edit draft"}
              </button>
              <button
                className="primary"
                disabled={
                  !draft.trim() || !ticket || ticket.status === "Closed"
                }
                onClick={() => insert(draft)}
              >
                Approve & insert into reply
              </button>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
