import { Card, Heading, Pill } from "./Layout";
import type { Section } from "../AgentPanels";
const channels = [
  [
    "App & web chat",
    "Demo enabled",
    "Authenticated in-app support & website widget",
    "Open inbox",
    "Native chat transport",
  ],
  [
    "WhatsApp Business",
    "Sandbox pending",
    "Official provider API · Account approval required",
    "Review setup",
    "24h service window, approved templates, and delivery events.",
  ],
  [
    "Shared email",
    "Choose provider",
    "Zoho Mail, Gmail, or Microsoft 365",
    "Review setup",
    "Threaded replies and mailbox-specific access.",
  ],
  [
    "Community forum",
    "API-dependent",
    "Availability and permissions to be confirmed",
    "Review requirements",
    "Private case links keep rider data out of public replies.",
  ],
];
export function Integrations({ go }: { go: (s: Section) => void }) {
  return (
    <>
      <Heading
        title="Channels & integrations"
        sub="One workspace. Purpose-built connections."
      />
      <div className="ws-banner">
        <Pill>Design preview</Pill>
        <span>
          Provider accounts and internal contracts still require validation.
        </span>
      </div>
      <div className="ws-halves">
        {channels.map(([name, state, description, action, detail], i) => (
          <Card key={name} title={name} sub={description}>
            <Pill>{state}</Pill>
            {i === 0 ? (
              <p>
                <button onClick={() => go("Inbox")}>{action} →</button>
              </p>
            ) : (
              <details>
                <summary>{action} →</summary>
                <p>{detail}</p>
              </details>
            )}
          </Card>
        ))}
      </div>
      <Card
        title="Existing systems remain the source of truth"
        sub="Support access is scoped and read-only"
      >
        <div className="ws-facts">
          {[
            "Customer platform",
            "IoT platform",
            "Mobile console",
            "Service system",
          ].map((s, i) => (
            <span key={s}>
              {s}
              <b>
                {
                  [
                    "Identity reference",
                    "Vehicle snapshot",
                    "App diagnostics",
                    "Job cards & history",
                  ][i]
                }
              </b>
              <small>Integration pending</small>
            </span>
          ))}
        </div>
      </Card>
      <div className="ws-columns">
        <Card title="Built to grow. Not enabled by default.">
          <p>
            Extend the adapter model without changing ticket ownership or
            customer identity.
          </p>
          {(["Voice support", "Proactive insights"] as const).map((s) => (
            <button key={s} onClick={() => go(s)}>
              {s} →
            </button>
          ))}
        </Card>
        <Card title="Before production">
          <p>
            Confirm provider accounts, identity mapping, role scopes, SLA
            calendars, retention, and service API contracts.
          </p>
        </Card>
      </div>
    </>
  );
}
