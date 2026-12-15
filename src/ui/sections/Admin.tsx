import { useState } from "react";
import { Card, Heading, Table, Tabs, Pill } from "./Layout";
const names = [
  "Agents & teams",
  "Roles & permissions",
  "Routing & SLA",
  "Audit log",
  "Data governance",
];
const matrix = [
  ["Manage agents & roles", "Yes", "No", "No", "No", "No"],
  [
    "Read assigned / team tickets",
    "Yes / scoped",
    "Yes / no",
    "Yes / yes",
    "Yes / scoped",
    "Yes / scoped",
  ],
  ["Send public replies", "Scoped", "Yes", "Yes", "Scoped", "Scoped"],
  ["Read IoT / app diagnostics", "Scoped", "Read", "Read", "Read", "Limited"],
  ["Update service job cards", "No", "No", "No", "No", "Scoped"],
  ["Audit / export", "Scoped", "No", "Scoped", "No", "No"],
];
export function Admin() {
  const [tab, setTab] = useState(names[1]);
  const team = (
    <Card title="Agents & teams" sub="20 agents · 3 teams">
      <Table
        columns={["Agent", "Role / team", "Security", "Workload"]}
        rows={[
          ["Meera S.", "Lead · Customer care", "MFA enabled", "8 active"],
          ["Kavin R.", "L2 · Technical support", "MFA enabled", "5 active"],
          ["Vignesh K.", "Service · Operations", "MFA enabled", "3 active"],
        ]}
      />
    </Card>
  );
  return (
    <>
      <Heading
        title="Administration"
        sub="The right access, for the right responsibility."
      >
        <Pill>Admin view preview</Pill>
        <button
          disabled
          title="Invitations require staff directory integration"
        >
          ＋ Invite agent
        </button>
      </Heading>
      <Tabs names={names} value={tab} select={setTab} />
      {tab === names[1] && (
        <Card
          title="Role-based access"
          sub="Proposed baseline · permissions are also checked against team, channel, assignment, and identity."
        >
          <Table
            columns={[
              "Permission",
              "Admin",
              "L1 agent",
              "Lead",
              "L2 tech",
              "Service",
            ]}
            rows={matrix}
          />
          <p className="ws-callout">
            Vehicle commands are unavailable in Phase 1.
          </p>
        </Card>
      )}
      {(tab === names[0] || tab === names[1]) && (
        <div className="ws-columns">
          {team}
          <Card title="Safe by default">
            <ol>
              {[
                "Deny unless explicitly allowed",
                "Verify ownership for sensitive data",
                "Revoke sessions on role change",
                "Record actor, scope, and reason",
              ].map((v) => (
                <li key={v}>{v}</li>
              ))}
            </ol>
            <button onClick={() => setTab(names[4])}>
              Configure governance →
            </button>
          </Card>
        </div>
      )}
      {tab === names[2] && (
        <Card title="Routing & SLA" sub="Proposed coverage">
          <Table
            columns={["Team", "Responsibility"]}
            rows={[
              ["L1", "Customer communication"],
              ["L2", "Technical investigation"],
              ["Service", "Job cards and repairs"],
            ]}
          />
        </Card>
      )}
      {tab === names[3] && (
        <Card title="Audit log">
          <p>Staff directory audit source is not connected.</p>
        </Card>
      )}
      {tab === names[4] && (
        <Card title="Data governance">
          <Table
            columns={["Policy", "Review owner"]}
            rows={[
              ["Retention and legal holds", "Privacy team"],
              ["Access and deletion requests", "Customer support"],
              ["Role changes", "Identity administrator"],
            ]}
          />
        </Card>
      )}
    </>
  );
}
