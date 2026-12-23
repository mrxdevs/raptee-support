import { useState } from "react";
import type { Ticket } from "../chat/types";

export default function CustomerContext({
  ticket,
  preview,
  onDraft,
  onActivity,
}: {
  ticket: Ticket;
  preview: boolean;
  onDraft: (text: string) => void;
  onActivity: () => void;
}) {
  const [tab, setTab] = useState("IoT"),
    [source, setSource] = useState(false);
  const charging = ticket.category === "Charging";
  const rows: Record<string, string[][]> = {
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
    Profile: [
      ["Name", ticket.customer],
      ...(ticket.cs_id ? [["Support ID", ticket.cs_id]] : []),
      ["Channel", ticket.channel],
      ["Account", "Signed-in rider"],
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
        <strong>{ticket.customer}</strong>
        {ticket.customer_phone ? (
          <a className="customer-phone" href={`tel:${ticket.customer_phone}`}>
            {ticket.customer_phone}
          </a>
        ) : (
          <small className="customer-phone">Phone unavailable</small>
        )}
        <span>
          ✓{" "}
          {preview
            ? "Identity & vehicle ownership verified"
            : "Signed-in rider"}
        </span>
        <small>
          {preview
            ? "Customer since Aug 2026 · Chennai · Sample"
            : ticket.vin_no
              ? [
                  ticket.vin_no,
                  ticket.user_type || "Access no longer listed",
                ].join(" · ")
              : "General support"}
        </small>
      </div>
      <div className="context-tabs" role="group" aria-label="Customer context">
        {Object.keys(rows).map((t) => (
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
            <span className={k === "Fault status" ? "fault" : ""}>{v}</span>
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
