import { contextAllowed, type Permission } from "../../chat/roles";
import { useState } from "react";
import { Heading, Card, Pill, Tabs } from "./Layout";
import type { Ticket } from "../../chat/types";
export function Customers({
  items,
  open,
  access,
  preview,
}: {
  items: Ticket[];
  open: (id: string) => void;
  access: readonly Permission[];
  preview: boolean;
}) {
  const [selected, setSelected] = useState(""),
    [query, setQuery] = useState(""),
    [tab, setTab] = useState(
      access.includes("Service") ? "Service history" : "Previous issues",
    );
  const keyFor = (ticket: Ticket) =>
    ticket.vin_no ?? ticket.cs_id ?? (preview ? ticket.customer : ticket.id);
  const groups = new Map<string, Ticket[]>();
  for (const ticket of items) {
    const key = keyFor(ticket);
    const group = groups.get(key);
    if (group) group.push(ticket);
    else groups.set(key, [ticket]);
  }
  const customers = [...groups],
    who = groups.has(selected) ? selected : customers[0]?.[0],
    history = groups.get(who) ?? [],
    current = history[0];
  const sample = preview && who === "Arjun Kumar",
    matched = preview && who === "Nisha Rao";
  const contextTabs = [
    "IoT telemetry",
    "Mobile console",
    "Service history",
    "Previous issues",
    "Profile",
  ].filter((t) => contextAllowed(t, access));
  return (
    <>
      <Heading title="Customers" sub="Know the rider. Respect the boundaries.">
        <Pill>Customer directory</Pill>
      </Heading>
      <div className="ws-directory">
        <Card title="Customer directory">
          <input
            aria-label="Search customers"
            placeholder="Search rider, VIN or Support ID"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <small>Recently active</small>
          {customers
            .filter(([, tickets]) =>
              tickets.some((t) =>
                [t.customer, t.cs_id, t.vin_no, t.support_code]
                  .join(" ")
                  .toLowerCase()
                  .includes(query.toLowerCase()),
              ),
            )
            .map(([n, [first]]) => (
              <button
                key={n}
                className="ws-source"
                aria-pressed={who === n}
                onClick={() => setSelected(n)}
              >
                <b>{first.customer}</b>
                <small>
                  {n === "Nisha Rao" && preview
                    ? "Needs verification"
                    : preview
                      ? "Signed-in rider"
                      : first.vin_no || first.ref}
                </small>
              </button>
            ))}
          <div className="ws-callout">
            <b>Matched ≠ verified</b>
            <p>
              A phone or email match does not unlock private customer or vehicle
              information.
            </p>
          </div>
        </Card>
        {current && (
          <div className="ws-stack">
            <Card
              title={current.customer}
              sub={
                sample
                  ? "CUS-004821 · English / Tamil · Customer since Aug 2026"
                  : (current.vin_no ?? current.support_code ?? current.ref)
              }
            >
              <Pill>
                {matched
                  ? "Needs verification"
                  : sample
                    ? "Verified owner"
                    : current.vin_no
                      ? "Vehicle customer"
                      : "Signed-in rider"}
              </Pill>{" "}
              <button onClick={() => open(current.id)}>
                Open current ticket ↗
              </button>
              {sample && (
                <div className="ws-facts">
                  <span>
                    Phone<b>+91 •••••• 4821</b>
                  </span>
                  <span>
                    Email<b>a••••@example.com</b>
                  </span>
                  <span>
                    Location<b>Chennai, Tamil Nadu</b>
                  </span>
                </div>
              )}
            </Card>
            <div className="ws-banner">
              <b>{sample ? "Raptee.HV T30" : "Vehicle context"}</b>
              <span>
                {sample
                  ? "TN 09 CX 3024 · VIN ending 4821"
                  : current.vin_no || "General support"}
              </span>
              <Pill>Read-only support access</Pill>
            </div>
            <Tabs names={contextTabs} value={tab} select={setTab} />
            <div className="ws-columns">
              <Card
                title={tab}
                sub={sample ? "Sample customer context" : "Customer record"}
              >
                {tab === "Profile" ? (
                  <p>
                    {current.customer} · {current.channel}
                  </p>
                ) : tab === "Previous issues" ? (
                  history.map((t) => (
                    <button key={t.id} onClick={() => open(t.id)}>
                      {t.vin_no || t.subject} ↗
                    </button>
                  ))
                ) : !sample ? (
                  <p>No verified source data available.</p>
                ) : tab === "Service history" ? (
                  <>
                    <Pill>Completed</Pill>
                    <h3>JC-2026-0084</h3>
                    <p>First scheduled service · Chennai experience centre</p>
                    <small>
                      18 Nov 2026 · 1,042 km · No charging fault recorded
                    </small>
                    <hr />
                    <p>Warranty · Active, terms apply</p>
                    <p>Next appointment · No appointment booked</p>
                  </>
                ) : tab === "IoT telemetry" ? (
                  <>
                    <h3>Battery SOC · 48%</h3>
                    <progress value={48} max={100} />
                    <p>Charger connected · Charging inactive</p>
                  </>
                ) : (
                  <p>App 2.4.1 · Android 15 · Cached at 9:42 AM</p>
                )}
              </Card>
              {access.includes("Mobile") && (
                <Card title="Mobile console">
                  <Pill>Unavailable</Pill>
                  <p>
                    {sample
                      ? "App 2.4.1 · Android 15"
                      : "No mobile session available"}
                  </p>
                  <small>
                    Live diagnostics unavailable. Conversations remain
                    available.
                  </small>
                </Card>
              )}
            </div>
            <Card title="Previous issues">
              {history.map((t) => (
                <button
                  className="ws-source"
                  key={t.id}
                  onClick={() => open(t.id)}
                >
                  {t.ref} · {t.vin_no || t.subject} · {t.status} ↗
                </button>
              ))}
            </Card>
          </div>
        )}
      </div>
    </>
  );
}
