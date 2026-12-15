import { Knowledge } from "./sections/Knowledge";
import { Customers } from "./sections/Customers";
import { Admin } from "./sections/Admin";
import { Overview, Analytics } from "./sections/Reporting";
import { Tickets } from "./sections/Tickets";
import { Integrations } from "./sections/Integrations";
import { Heading, Card } from "./sections/Layout";
import type { Message, Ticket } from "../chat/types";

const sections = [
  "Overview",
  "Inbox",
  "Tickets",
  "Customers",
  "Knowledge base",
  "Analytics",
  "Administration",
  "Integrations",
  "Voice support",
  "Proactive insights",
] as const;
export type Section = (typeof sections)[number];
const icons = ["▦", "▤", "▧", "♧", "▥", "▥", "⚙", "⇄", "♧", "◎"];
export function AgentNavigation({
  section,
  choose,
}: {
  section: Section;
  choose: (s: Section) => void;
}) {
  return (
    <nav className="agent-nav" aria-label="Workspace navigation">
      <label className="nav-compact">
        Workspace{" "}
        <select
          aria-label="Workspace section"
          value={section}
          onChange={(e) => choose(e.target.value as Section)}
        >
          {sections.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      <div className="nav-full">
        {sections.map((s, i) => (
          <div key={s}>
            {(i === 0 || i === 6 || i === 8) && (
              <p className="meta-label">
                {i === 0 ? "WORKSPACE" : i === 6 ? "MANAGEMENT" : "EXTENSIONS"}
              </p>
            )}
            <button
              className={section === s ? "chosen" : ""}
              aria-current={section === s ? "page" : undefined}
              onClick={() => choose(s)}
            >
              <span aria-hidden="true">{icons[i]}</span>
              {s}
            </button>
          </div>
        ))}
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
      page = <Customers items={items} open={open} preview={preview} />;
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
