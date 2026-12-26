import { useEffect, useState } from "react";
import { Knowledge } from "./sections/Knowledge";
import { Customers } from "./sections/Customers";
import { Admin } from "./sections/Admin";
import { Overview, Analytics } from "./sections/Reporting";
import { Tickets } from "./sections/Tickets";
import { Integrations } from "./sections/Integrations";
import { Heading, Card } from "./sections/Layout";
import type { Message, Ticket } from "../chat/types";

const sections = [
  "Inbox",
  "Tickets",
  "Customers",
  "Knowledge base",
  "Analytics",
  "Administration",
  "Integrations",
  "Voice support",
  "Proactive insights",
  "Overview",
] as const;
export type Section = (typeof sections)[number];
const icons = [
  "M3 13l3-9h12l3 9v7H3z M3 13h5l2 3h4l2-3h5",
  "M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4z M15 8v1m0 3v1m0 3v1",
  "M15 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M3 20c0-8 16-8 16 0 M18 5q5 3 0 6 M20 15q2 1 2 5",
  "M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14",
  "M4 4v16h17 M9 16v-5m5 5V5m5 11V9",
  "M12 2l8 3v6q0 7-8 11-8-4-8-11V5z M9 12l2 2 4-5",
  "M3 8h17l-4-4 M21 16H4l4 4",
  "M3 14v-2a9 9 0 1 1 18 0v5q0 4-6 4 M3 12h4v6H3z M17 12h4v6h-4z",
  "M9 17c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9z M10 21h4",
  "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
];
const navKey = "raptee.agent.navCollapsed";
export function AgentNavigation({
  section,
  choose,
  canManage,
}: {
  canManage: boolean;
  section: Section;
  choose: (s: Section) => void;
}) {
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(navKey) === "true");
    } catch {
      // Storage can be disabled in private browsing.
    }
  }, []);
  const label = collapsed ? "Expand sidebar" : "Collapse sidebar";
  return (
    <nav
      className="agent-nav"
      aria-label="Workspace navigation"
      data-collapsed={collapsed}
    >
      <label className="nav-compact">
        Workspace{" "}
        <select
          aria-label="Workspace section"
          value={section}
          onChange={(e) => choose(e.target.value as Section)}
        >
          {sections.map((s) =>
            s === "Administration" && !canManage ? null : (
              <option key={s}>{s}</option>
            ),
          )}
        </select>
      </label>
      <div className="nav-full">
        <div className="nav-heading">
          <span className="meta-label">WORKSPACE</span>
          <button
            type="button"
            className="nav-toggle"
            aria-label={label}
            title={label}
            aria-expanded={!collapsed}
            onClick={() => {
              setCollapsed(!collapsed);
              try {
                localStorage.setItem(navKey, String(!collapsed));
              } catch {
                // The toggle still works for this visit.
              }
            }}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="2" y="4" width="20" height="16" rx="3" />
              <path d="M9 4v16" />
              <path d={collapsed ? "M14 9l3 3-3 3" : "M17 9l-3 3 3 3"} />
            </svg>
          </button>
        </div>
        {sections.map((s, i) =>
          s === "Administration" && !canManage ? null : (
            <div
              key={s}
              className={i === 5 || i === 7 ? "nav-group" : undefined}
            >
              {(i === 5 || i === 7) && (
                <p className="meta-label">
                  {i === 5 ? "MANAGEMENT" : "EXTENSIONS"}
                </p>
              )}
              <button
                aria-label={s}
                title={collapsed ? s : undefined}
                className={section === s ? "chosen" : ""}
                aria-current={section === s ? "page" : undefined}
                onClick={() => choose(s)}
              >
                <svg
                  aria-hidden="true"
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d={icons[i]} />
                </svg>
                <span>{s}</span>
              </button>
            </div>
          ),
        )}
      </div>
    </nav>
  );
}

type PanelProps = {
  section: Section;
  items: Ticket[];
  ticket?: Ticket;
  messages: Message[];
  select: (id: string) => void;
  go: (s: Section) => void;
  insert: (s: string) => void;
  open: (id: string) => void;
  access: readonly import("../chat/roles").Permission[];
  preview: boolean;
};
export function SectionPanel(props: PanelProps) {
  const {
    section,
    items,
    ticket,
    messages,
    select,
    open,
    preview,
    go,
    insert,
  } = props;
  let page;
  switch (section) {
    case "Customers":
      page = (
        <Customers
          access={props.access}
          items={items}
          open={open}
          preview={preview}
        />
      );
      break;
    case "Tickets":
      page = (
        <Tickets
          items={items}
          ticket={ticket}
          messages={messages}
          select={select}
          open={open}
        />
      );
      break;
    case "Voice support":
    case "Proactive insights":
      page = (
        <>
          <Heading title={section} sub="Planned extension" />
          <Card
            title={
              section === "Voice support"
                ? "Voice & telephony"
                : "Proactive fault insights"
            }
          >
            <p>
              {section === "Voice support"
                ? "Future candidate · consent and provider review required."
                : "Future candidate · safety and data quality review required."}
            </p>
            <button onClick={() => go("Integrations")}>
              Channels & integrations →
            </button>
          </Card>
        </>
      );
      break;
    default:
      if (!preview) {
        page = (
          <>
            <Heading title={section} />
            <Card title="Integration pending">
              <p>The data source for this workspace has not been connected.</p>
            </Card>
          </>
        );
        break;
      }
      switch (section) {
        case "Knowledge base":
          page = <Knowledge ticket={ticket} insert={insert} />;
          break;
        case "Administration":
          page = <Admin />;
          break;
        case "Overview":
          page = <Overview items={items} open={open} go={go} />;
          break;
        case "Analytics":
          page = <Analytics go={go} />;
          break;
        case "Integrations":
          page = <Integrations go={go} />;
          break;
      }
  }
  return <section className="section-page ws-page">{page}</section>;
}
