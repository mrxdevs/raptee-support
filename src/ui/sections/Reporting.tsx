import { useState } from "react";
import type { Ticket } from "../../chat/types";
import type { Section } from "../AgentPanels";
import { Card, Heading, Metrics, Pill, Table, Tabs } from "./Layout";
const teams = [
  ["L1 · Customer care", "214", "78.4%", "94 / 100", "8"],
  ["L2 · Technical support", "62", "64.5%", "96 / 100", "3"],
  ["Service operations", "39", "71.8%", "93 / 100", "1"],
];
export function Overview({
  items,
  open,
  go,
}: {
  items: Ticket[];
  open: (id: string) => void;
  go: (s: Section) => void;
}) {
  return (
    <>
      <small className="ws-kicker">MONDAY, 30 NOVEMBER</small>
      <Heading
        title="Support overview"
        sub="A clear view of your riders, conversations, and team."
      >
        <Pill>Today</Pill>
      </Heading>
      <Metrics
        values={[
          ["Open tickets", "128", "18 require a response"],
          ["First response", "3m 42s", "↓ 18% vs previous period"],
          ["SLA compliance", "96.8%", "↑ 2.1% vs previous period"],
          ["Customer satisfaction", "4.8 / 5", "From 86 ratings this week"],
        ]}
      />
      <div className="ws-banner amber">
        <b>6 tickets need attention</b>
        <span>4 approaching SLA · 2 overdue</span>
        <button onClick={() => go("Tickets")}>Review queue →</button>
      </div>
      <div className="ws-columns">
        <Card title="Your priority queue" sub="Assigned to your team">
          <Table
            columns={["Ticket / customer", "Channel", "Owner", "Status"]}
            rows={items.slice(0, 4).map((t) => [
              <button
                className="text-action"
                key={t.id}
                onClick={() => open(t.id)}
              >
                {t.subject}
                <small>
                  {t.customer} · {t.ref}
                </small>
              </button>,
              t.channel,
              t.owner || "Unassigned",
              t.status,
            ])}
          />
          <button onClick={() => go("Tickets")}>View all tickets ↗</button>
        </Card>
        <Card
          title="Every channel, connected"
          sub="Incoming conversations · today"
        >
          <h3>
            186 <small>across 4 channels</small>
          </h3>
          {[
            ["WhatsApp", 84],
            ["App & web chat", 67],
            ["Email", 35],
          ].map(([n, v]) => (
            <div key={n} className="ws-bar">
              <span>{n}</span>
              <progress max={100} value={Number(v)} />
              <b>{v}</b>
            </div>
          ))}
          <small>Forum · Pending API approval</small>
        </Card>
      </div>
      <Card
        title="Ready for the next conversation"
        sub="12 agents available · Routing balances language, skills, and active workload."
      >
        <div className="ws-facts">
          {[
            "L1 · Customer care",
            "L2 · Technical support",
            "Service operations",
          ].map((s, i) => (
            <span key={s}>
              {s}
              <b>{["8 / 12", "3 / 5", "1 / 3"][i]} online</b>
              <progress value={[8, 3, 1][i]} max={[12, 5, 3][i]} />
            </span>
          ))}
        </div>
        <button onClick={() => go("Administration")}>Manage team →</button>
      </Card>
    </>
  );
}
export function Analytics({ go }: { go: (s: Section) => void }) {
  const [tab, setTab] = useState("Overview");
  const opts = [
    "Overview",
    "Team workload",
    "Quality assurance",
    "Incidents",
    "Metric definitions",
  ];
  const team = (
    <Card title="Team performance">
      <Table
        columns={["Team", "Resolved", "First contact", "QA score", "Active"]}
        rows={teams}
      />
    </Card>
  );
  return (
    <>
      <Heading
        title="Performance & quality"
        sub="Measure what matters to every rider."
      >
        <Pill>23–30 Nov 2026</Pill>
        <a
          className="ws-link"
          download="sample-team-performance.csv"
          href={
            "data:text/csv;charset=utf-8," +
            encodeURIComponent(
              [
                "Team,Resolved,First contact,QA score,Active",
                ...teams.map((r) => r.join(",")),
              ].join("\n"),
            )
          }
        >
          Export report ↓
        </a>
      </Heading>
      <Tabs names={opts} value={tab} select={setTab} />
      {tab === opts[0] ? (
        <>
          <Metrics
            values={[
              ["Median first response", "3m 42s", "p95 · 9m 12s"],
              ["Median resolution", "1h 26m", "p95 · 7h 18m"],
              ["SLA compliance", "96.8%", "↑ 2.1% vs previous period"],
              ["CSAT", "4.8 / 5", "86 responses · 42% response rate"],
            ]}
          />
          <div className="ws-columns">
            <Card
              title="Conversations over time"
              sub="Daily volume · all enabled channels"
            >
              <div className="chart-key">
                ● Inbound　<span>● Resolved</span>
              </div>
              <svg
                viewBox="0 0 570 150"
                role="img"
                aria-label="Sample daily inbound and resolved conversations from Tuesday to Monday"
                className="ws-chart"
              >
                {[20, 60, 100, 140].map((y) => (
                  <line
                    key={y}
                    x1="0"
                    x2="570"
                    y1={y}
                    y2={y}
                    stroke="#e1e8e8"
                  />
                ))}
                <polyline
                  points="0,88 94,75 190,92 285,45 380,60 475,26 570,40"
                  stroke="#00777d"
                  fill="none"
                  strokeWidth="3"
                />
                <polyline
                  points="0,112 94,90 190,105 285,73 380,82 475,54 570,64"
                  stroke="#81c2bc"
                  fill="none"
                  strokeWidth="3"
                />
              </svg>
              <div className="ws-days">
                {[
                  "Tue 24",
                  "Wed 25",
                  "Thu 26",
                  "Fri 27",
                  "Sat 28",
                  "Sun 29",
                  "Mon 30",
                ].map((x) => (
                  <small key={x}>{x}</small>
                ))}
              </div>
            </Card>
            <Card title="Backlog health" sub="128 open tickets · by age">
              {["< 4 hours", "4–24 hours", "1–3 days", "> 3 days"].map(
                (s, i) => (
                  <div key={s} className="ws-bar">
                    <span>{s}</span>
                    <progress max={80} value={[72, 38, 14, 4][i]} />
                    <b>{[72, 38, 14, 4][i]}</b>
                  </div>
                ),
              )}
              <Pill>Reopened 3.2%</Pill>
            </Card>
          </div>
          <div className="ws-columns">
            {team}
            <Card title="Repeat issue watch">
              <Pill>Needs review</Pill>
              <h3>App pairing · 12 cases</h3>
              <small>T30 · App v2.4.1 · Last 7 days</small>
              <button onClick={() => go("Tickets")}>Review cases →</button>
            </Card>
          </div>
        </>
      ) : tab === opts[1] || tab === opts[2] ? (
        team
      ) : tab === opts[3] ? (
        <Card title="Incident review">
          <p>App pairing trend · awaiting investigation</p>
        </Card>
      ) : (
        <Card title="Metric definitions">
          <Table
            columns={["Metric", "Definition"]}
            rows={[
              ["First response", "Time to the first public agent reply"],
              ["Resolution", "Time from case creation to resolution"],
              ["CSAT", "Average submitted support rating"],
            ]}
          />
        </Card>
      )}
    </>
  );
}
