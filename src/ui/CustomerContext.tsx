import { contextAllowed, type Permission } from "../chat/roles";
import { useState } from "react";
import type { Ticket } from "../chat/types";

export default function CustomerContext({
  ticket,
  access,
  preview,
  onDraft,
  onActivity,
}: {
  ticket: Ticket;
  access: readonly Permission[];
  preview: boolean;
  onDraft: (text: string) => void;
  onActivity: () => void;
}) {
  const [tab, setTab] = useState("Profile"),
    [source, setSource] = useState(false);
  const [copied, setCopied] = useState(false);
  const charging = ticket.category === "Charging";
  const rows: Record<string, string[][]> = {
    Profile: [
      [ticket.vin_no ? "Vehicle customer" : "Rider", ticket.customer],
      ...(ticket.support_code ? [["Support ID", ticket.support_code]] : []),
      ["Channel", ticket.channel],
      ["Chat", ticket.vin_no ? "Shared by VIN" : "Private support"],
    ],
    IoT: preview
      ? [
          ["Charger", "Connected"],
          ["Charging", "Inactive"],
          ["Fault status", "Review required"],
        ]
      : [],
    Mobile: preview
      ? [
          ["Platform", "Android"],
          ["App version", "2.4.0"],
          ["Last sync", "Sample session"],
        ]
      : [],
    Service: preview
      ? [
          ["Service type", "Scheduled maintenance"],
          ["Job card", "Sample record"],
        ]
      : [],
    Issues: [
      ["Current issue", ticket.subject],
      ["Ticket", ticket.ref],
      ["Status", ticket.status],
    ],
  };
  const titles: Record<string, string> = {
    IoT: "Vehicle telemetry",
    Mobile: "Mobile diagnostics",
    Service: "Service history",
    Issues: "Issues",
    Profile: "Customer profile",
  };
  return (
    <section className="customer-context context-frame">
      <div className="context-heading">
        <h3>Customer context</h3>
        <button onClick={() => setTab("Profile")}>Open profile ↗</button>
      </div>
      <div className="context-identity">
        <div className="rider-contact">
          <b aria-hidden="true">
            {ticket.customer
              .trim()
              .split(/\s+/)
              .slice(0, 2)
              .map((n) => n[0])
              .join("")
              .toUpperCase()}
          </b>
          <div>
            <strong>{ticket.customer}</strong>
            {ticket.customer_phone ? (
              <a
                className="customer-phone"
                href={`tel:${ticket.customer_phone}`}
              >
                {ticket.vin_no ? "Last rider · " : ""}
                {ticket.customer_phone}
              </a>
            ) : (
              <small>Phone unavailable</small>
            )}
          </div>
        </div>
        <div className="rider-vehicle">
          <span>
            {ticket.vin_no ? "Shared vehicle chat" : "✓ Signed-in rider"}
          </span>
          {ticket.vin_no && (
            <small>{ticket.user_type || "Access no longer listed"}</small>
          )}
        </div>
        <small>{ticket.vin_no || "General support"}</small>
      </div>
      <div className="context-tabs" role="group" aria-label="Customer context">
        {Object.keys(rows)
          .filter((t) => contextAllowed(t, access))
          .map((t) => (
            <button key={t} onClick={() => setTab(t)} aria-pressed={t === tab}>
              {t}
            </button>
          ))}
      </div>
      <div className="context-data">
        <h4 className={tab === "IoT" ? "sr" : ""}>{titles[tab]}</h4>
        {tab === "IoT" && preview && (
          <>
            <details className="vehicle-picker">
              <summary>
                <strong>Raptee.HV T30</strong>
                <small>TN 09 CX 3024 · VIN ending 4821</small>
              </summary>
              <p>Registered vehicle for this sample profile</p>
            </details>
            <div className="signal">
              <b>● Online</b>
              <small>IoT platform · sample snapshot</small>
            </div>
            <div className="battery">
              <small>BATTERY SOC</small>
              <strong>48%</strong>
              <meter
                aria-label="Battery state of charge"
                min="0"
                max="100"
                value="48"
              >
                48%
              </meter>
            </div>
          </>
        )}
        {["IoT", "Mobile", "Service"].includes(tab) &&
          !(tab === "IoT" && preview) && (
            <small>{preview ? "Sample data" : "Source not connected"}</small>
          )}
        {rows[tab].map(([k, v]) => (
          <div key={k} className="context-row">
            <span>{k}</span>
            {k === "Support ID" ? (
              <button
                className="support-code"
                title="Copy Support ID"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(v);
                    setCopied(true);
                  } catch {
                    window.prompt("Copy Support ID", v);
                  }
                }}
              >
                {v} <small>{copied ? "Copied" : "Copy"}</small>
              </button>
            ) : (
              <span className={k === "Fault status" ? "fault" : ""}>{v}</span>
            )}
          </div>
        ))}
        {tab === "IoT" && preview && (
          <small>Read-only telemetry · sample fetched at 10:25:15 AM</small>
        )}
      </div>
      <div className="sop">
        <div className="context-heading">
          <b>SOP suggestion</b>
          {preview && charging && <span>Review required</span>}
        </div>
        {preview && charging ? (
          <>
            <strong>Charging session not starting</strong>
            <small>T30 · Sample SOP CHG-04 · v2.3</small>
            <p>
              Review the source before drafting any diagnostic instructions.
            </p>
            <div className="sop-actions">
              <button aria-expanded={source} onClick={() => setSource(!source)}>
                {source ? "Hide source" : "View source ↗"}
              </button>
              <button
                className="primary"
                disabled={ticket.status === "Closed"}
                onClick={() =>
                  onDraft(
                    "Could you share the message on the charger display and when the charging session stopped?",
                  )
                }
              >
                Draft reply
              </button>
            </div>
            {source && (
              <p className="source-copy">
                <b>CHG-04 · Sample excerpt</b>
                <br />
                Record the charger display message and when the session stopped.
                Route the case to the service team for diagnosis.
              </p>
            )}
          </>
        ) : (
          <p>
            {preview
              ? "No matching sample SOP for this case."
              : "Knowledge source not connected."}
          </p>
        )}
      </div>
      <small>Drafts stay internal until you review and send.</small>
      <button className="activity-link" onClick={onActivity}>
        View ticket &amp; activity →
      </button>
    </section>
  );
}
