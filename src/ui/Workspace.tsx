"use client";
import { canAdd, permissions } from "../chat/roles";
import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import type { Actor, Role, Ticket } from "../chat/types";
import { AgentNavigation, SectionPanel, type Section } from "./AgentPanels";
import CustomerContext from "./CustomerContext";
import { Thread } from "./Thread";
import { SessionHistory } from "./ChatSessions";
import { MentionText } from "./Mentions";
import { inboxDate } from "./conversation";
import { useInbox } from "./useInbox";
import { api } from "./api";
import { SupportLogin, ManageAgents } from "./SupportLogin";
type Session = { support?: boolean; actor: Actor | null; preview: boolean };
export default function Workspace({
  surface,
  embedded = false,
}: {
  surface: Role;
  embedded?: boolean;
}) {
  const [section, setSection] = useState<Section>("Inbox");
  const [session, setSession] = useState<Session | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    const ended = () => setSession((s) => s && { ...s, actor: null });
    window.addEventListener("support-session-ended", ended);
    api<Session>("session")
      .then(setSession)
      .catch((e) => setError(e.message));
    return () => window.removeEventListener("support-session-ended", ended);
  }, []);
  async function login() {
    setBusy(true);
    try {
      await api("session", "POST", { role: surface });
      setSession(await api<Session>("session"));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    try {
      await api("session", "DELETE");
      setSession((s) => s && { ...s, actor: null });
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const active = session?.actor?.role === surface ? session.actor : null;
  return (
    <>
      <header>
        <div className="brand">
          <img src="/logo.png" alt="Raptee.HV" />
          <span>
            {surface === "agent" ? "Support workspace" : "Rider support"}
          </span>
        </div>
        <div className="head-actions">
          {session?.preview && !embedded && (
            <Link href={surface === "agent" ? "/rider" : "/"}>
              {surface === "agent" ? "Rider view" : "Agent view"} ↗
            </Link>
          )}
          {active?.role === "agent" && session?.preview && (
            <span className="ws-demo">Demo data</span>
          )}
          {active && canAdd(active) && (
            <button onClick={() => setSection("Administration")}>
              Manage access
            </button>
          )}
          {active && (
            <>
              {active.role === "rider" && (
                <span
                  style={{
                    maxWidth: "30vw",
                    overflow: "hidden",
                    whiteSpace: "nowrap",
                    textOverflow: "ellipsis",
                  }}
                  title={active.name}
                >
                  {active.name}
                </span>
              )}
              <span className="avatar staff">{active.name.slice(0, 1)}</span>
              <button onClick={logout}>Sign out</button>
            </>
          )}
        </div>
      </header>
      {error && <div role="alert">{error}</div>}
      {active ? (
        <Inbox
          section={section}
          setSection={setSection}
          key={active.sub}
          actor={active}
          preview={!!session?.preview}
        />
      ) : (
        <div className="landing">
          <div className="entry">
            <div className="eyebrow">
              RAPTEE.HV /{" "}
              {surface === "agent" ? "SUPPORT OPERATIONS" : "CUSTOMER SUPPORT"}
            </div>
            <h1>
              {surface === "agent" ? "Support workspace" : "Live rider support"}
            </h1>
            <p>
              {surface === "agent"
                ? "Sign in to manage rider conversations, review cases and coordinate with your support team."
                : "Sign in to start a conversation, check your support history or follow up on a resolution."}
            </p>
            {session?.preview ? (
              <button className="primary" disabled={busy} onClick={login}>
                {surface === "agent"
                  ? "Enter agent test workspace"
                  : "Sign in as test rider"}{" "}
                →
              </button>
            ) : session?.support ? (
              <SupportLogin agent={surface === "agent"} key={surface} />
            ) : session ? (
              <a className="button" href={"/api/auth/start?surface=" + surface}>
                Sign in with Raptee →
              </a>
            ) : (
              <p>Loading workspace…</p>
            )}
            {session?.preview && (
              <small>Private test workspace · Sample accounts</small>
            )}
          </div>
          <div className="hero-bike">
            <img src="/t30.webp" alt="Raptee.HV T30 Sport" />
          </div>
        </div>
      )}
    </>
  );
}
function Inbox({
  actor,
  preview,
  section,
  setSection,
}: {
  actor: Actor;
  preview: boolean;
  section: Section;
  setSection: (s: Section) => void;
}) {
  const [selected, setSelected] = useState<string | null>(null),
    [tab, setTab] = useState("All"),
    [search, setSearch] = useState(""),
    [mobile, setMobile] = useState(false);
  const [modal, setModal] = useState<"details" | "activity" | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const composerRef = useRef<{ insertDraft: (text: string) => void }>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const {
      items,
      devices,
      vin,
      setVin,
      current,
      thread,
      typing,
      error: networkError,
      ready,
      refresh,
      offset,
      setOffset,
    } = useInbox(
      selected,
      actor.role,
      section === "Inbox" ? tab : "All",
      section === "Inbox" && /^C-\d{6,}$/i.test(search.trim())
        ? search.trim().toUpperCase()
        : "",
    ),
    staff = actor.role === "agent";
  useEffect(() => {
    if (section !== "Inbox" || !thread || !staff) return;
    if (
      (tab === "Mine" && !thread.item.assignee_ids?.includes(actor.sub)) ||
      (tab === "Unassigned" && thread.item.owner)
    ) {
      setSelected(null);
      setMobile(false);
      setModal(null);
    }
  }, [section, tab, thread, staff, actor.sub]);
  useEffect(() => {
    if (modal) dialog.current?.showModal();
    else dialog.current?.close();
  }, [modal]);
  if (!staff)
    return (
      <main className="direct-chat thread-open">
        <section className="thread">
          {networkError && <div role="alert">{networkError}</div>}
          {ready && devices.length > 0 && (
            <label className="chat-scope">
              Conversation
              <select
                value={vin ?? "__choose"}
                onChange={(e) => setVin(e.target.value)}
              >
                {vin === null && (
                  <option disabled value="__choose">
                    Select a motorcycle or general support
                  </option>
                )}
                <option value="">General support</option>
                {devices.map((d) => (
                  <option key={d.vin_no} value={d.vin_no}>
                    {[d.model?.toUpperCase(), d.reg_no, d.vin_no, d.user_type]
                      .filter(Boolean)
                      .join(" · ")}
                  </option>
                ))}
              </select>
            </label>
          )}
          {ready && vin === null ? (
            <p className="empty">
              Choose a motorcycle for a vehicle question or general support for
              anything else.
            </p>
          ) : ready && (thread || !current) ? (
            <Thread
              key={vin}
              item={
                (current && {
                  ...current,
                  feedback: thread?.item.feedback,
                }) ?? {
                  vin_no: vin || null,
                  id: "",
                  ref: "",
                  customer:
                    devices.find((d) => d.vin_no === vin)?.customer ?? "",
                  subject: "",
                  category: "",
                  channel: "",
                  owner: null,
                  status: "New",
                  version: 0,
                  updated_at: "",
                }
              }
              messages={thread?.messages ?? []}
              role="rider"
              typing={typing}
              refresh={refresh}
              composerRef={composerRef}
              action={() => {}}
              busyAction={false}
              activity={() => {}}
              back={() => {}}
              details={() => {}}
            />
          ) : (
            <p className="empty">Loading chat…</p>
          )}
        </section>
      </main>
    );
  const visible = items.filter(
    (c) =>
      (tab === "All" ||
        (tab === "Mine" ? c.assignee_ids?.includes(actor.sub) : !c.owner)) &&
      [
        c.ref,
        c.subject,
        c.customer,
        c.latest,
        c.vin_no,
        c.cs_id,
        c.support_code,
        c.last_author,
      ]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  async function action(type: string) {
    if (!thread || busy) return;
    setBusy(true);
    setError("");
    try {
      await api("conversations/" + thread.item.id, "POST", {
        type: "transition",
        action: type,
        version: thread.item.version,
      });
      refresh();
      setModal(null);
    } catch (e) {
      setError((e as Error).message);
      refresh();
    } finally {
      setBusy(false);
    }
  }
  const ticketDetails = (c: Ticket) => (
    <>
      <h3>Case details</h3>
      <div className="profile identity">
        <span className="avatar tone0">
          {c.customer
            .split(" ")
            .map((w) => w[0])
            .join("")}
        </span>
        <div>
          <b>{c.customer}</b>
          <div className="verified">
            {c.vin_no ? "Vehicle customer" : "Signed-in rider"}
          </div>
        </div>
      </div>

      {preview && !staff && (
        <>
          <div className="meta-label">SAMPLE VEHICLE</div>
          <div className="card">
            <img src="/t30.webp" alt="Red T30 Sport" />
            <div className="caption">
              <b>Raptee.HV T30 Sport</b>
            </div>
          </div>
        </>
      )}
      <div className="details-block">
        <div className="meta-label">TICKET DETAILS</div>
        {[
          ["Reference", c.ref],
          ...(c.cs_id
            ? [
                ["Conversation", c.vin_no || "General support"],
                ...(c.vin_no
                  ? [["Last known access", c.user_type || "No longer listed"]]
                  : []),
              ]
            : []),
          ["Category", c.category],
          ["Channel", c.channel],
          ["Assigned to", c.owner || "Unassigned"],
        ].map(([k, v]) => (
          <div className="row" key={k}>
            <span>{k}</span>
            <b>{v}</b>
          </div>
        ))}
      </div>
      <div className="details-block">
        <div className="meta-label">RESOLUTION</div>
        <p className="sub">{c.status}</p>
        {(staff
          ? c.status === "New"
            ? [["claim", "Claim case"]]
            : c.status === "In progress"
              ? [["resolve", "Propose resolution"]]
              : []
          : c.status === "Awaiting confirmation"
            ? [
                ["close", "Yes, close my ticket"],
                ["reopen", "I still need help"],
              ]
            : c.status === "Closed"
              ? [["reopen", "Reopen case"]]
              : []
        ).map(([k, v]) => (
          <button
            disabled={busy}
            className="wide"
            key={k}
            onClick={() => action(k)}
          >
            {v}
          </button>
        ))}
      </div>
    </>
  );
  const details = (c: Ticket) =>
    staff ? (
      <CustomerContext
        key={c.id}
        access={actor.permissions ?? permissions}
        ticket={c}
        preview={preview}
        onActivity={() => setModal("activity")}
        onDraft={(text) => {
          if (modal) setModal(null);
          composerRef.current?.insertDraft(text);
        }}
      />
    ) : (
      ticketDetails(c)
    );
  return (
    <>
      {(error || networkError) && (
        <div className="alert" role="alert">
          {error || networkError}{" "}
          <button
            onClick={() => {
              setError("");
              refresh();
            }}
          >
            Refresh
          </button>
        </div>
      )}
      <main
        className={[
          mobile ? "thread-open" : "",
          staff ? "agent-layout" : "",
          staff && section !== "Inbox" ? "section-open" : "",
        ].join(" ")}
      >
        {staff && (
          <AgentNavigation
            canManage={preview || canAdd(actor)}
            section={section}
            choose={setSection}
          />
        )}
        {section === "Administration" && !preview ? (
          <section className="section-page ws-page">
            {canAdd(actor) ? (
              <ManageAgents actor={actor} />
            ) : (
              <p>Only administrators can manage access.</p>
            )}
          </section>
        ) : (
          staff &&
          section !== "Inbox" && (
            <SectionPanel
              access={actor.permissions ?? permissions}
              key={section}
              section={section}
              items={items}
              ticket={thread?.item}
              messages={thread?.messages ?? []}
              select={setSelected}
              go={setSection}
              insert={(text) => {
                setSection("Inbox");
                setMobile(true);
                composerRef.current?.insertDraft(text);
              }}
              preview={preview}
              open={(id) => {
                setTab("All");
                setSelected(id);
                setMobile(true);
                setSection("Inbox");
              }}
            />
          )
        )}
        <aside id="queue">
          <div className="title">
            <div className="eyebrow">
              {staff ? "SUPPORT WORKSPACE" : "RIDER SUPPORT"}
            </div>
            <h1>
              Inbox{" "}
              {items[0]?.total_unread ? (
                <span className="unread">{items[0].total_unread}</span>
              ) : null}
            </h1>
          </div>
          <label className="search">
            <input
              placeholder="Search conversations"
              aria-label="Search conversations"
              value={search}
              onChange={(e) => {
                setOffset(0);
                setSearch(e.target.value);
              }}
            />
          </label>
          {staff && (
            <div className="filters">
              {["All", "Mine", "Unassigned"].map((t) => (
                <button
                  className={tab === t ? "active" : ""}
                  key={t}
                  onClick={() => {
                    setTab(t);
                    setOffset(0);
                  }}
                >
                  {t}
                </button>
              ))}
            </div>
          )}
          <div className="list-heading">
            CONVERSATIONS <span>{visible.length}</span>
          </div>
          <div id="cases">
            {visible.map((c, i) => (
              <button
                className={"case " + (c.id === thread?.item.id ? "active" : "")}
                key={c.id}
                onClick={() => {
                  setSelected(c.id);
                  setMobile(true);
                  setError("");
                }}
              >
                <span className={"avatar tone" + (i % 4)}>
                  {c.customer
                    .split(" ")
                    .map((w) => w[0])
                    .join("")}
                </span>
                <span className="body">
                  <strong>
                    {c.customer}{" "}
                    {c.unread ? (
                      <span className="unread">{c.unread}</span>
                    ) : null}
                  </strong>
                  {c.cs_id && (
                    <small className="preview-line case-vin">
                      {c.vin_no || "General support"}
                    </small>
                  )}
                  <small className="preview-line">
                    {c.last_kind === "agent" && (
                      <span
                        className={"ticks " + (c.last_read ? "Read" : "")}
                        title={
                          c.last_read
                            ? "Read"
                            : c.last_delivered
                              ? "Delivered"
                              : "Sent"
                        }
                      >
                        {c.last_delivered ? "✓✓" : "✓"}{" "}
                      </span>
                    )}
                    {c.last_kind && (
                      <span className="preview-author">
                        {c.last_kind === "rider"
                          ? c.customer.split(/\s+/)[0] || "Rider"
                          : c.last_author || "Agent"}
                        :{" "}
                      </span>
                    )}
                    {c.last_kind === "agent" && c.latest ? (
                      <MentionText text={c.latest} />
                    ) : (
                      c.latest || c.subject
                    )}
                  </small>
                  <em className="case-footer">
                    <span>{c.status}</span>
                    {c.last_time && (
                      <time
                        dateTime={c.last_time}
                        title={new Date(c.last_time).toLocaleString()}
                      >
                        {inboxDate(new Date(c.last_time))}
                      </time>
                    )}
                  </em>
                </span>
              </button>
            ))}
            {!visible.length && (
              <p className="empty">
                {ready
                  ? "No matching conversations."
                  : "Loading conversations…"}
              </p>
            )}
          </div>
          {(offset > 0 || items.length === 50) && (
            <div>
              <button disabled={!offset} onClick={() => setOffset(offset - 50)}>
                Previous
              </button>
              <button
                disabled={items.length < 50}
                onClick={() => setOffset(offset + 50)}
              >
                Next
              </button>
            </div>
          )}
          <footer>
            <i />
            {preview ? "Private test workspace" : "Raptee.HV support"}
          </footer>
        </aside>
        <section className="thread">
          {thread ? (
            <Thread
              composerRef={composerRef}
              action={action}
              busyAction={busy}
              activity={() => setModal("activity")}
              key={thread.item.id}
              item={thread.item}
              messages={thread.messages}
              role={actor.role}
              typing={typing}
              refresh={refresh}
              back={() => setMobile(false)}
              details={() => setModal("details")}
            />
          ) : (
            <p className="empty">
              {ready
                ? "Select a case to view the conversation."
                : "Loading inbox…"}
            </p>
          )}
        </section>
        <aside id="details">{thread && details(thread.item)}</aside>
      </main>
      <dialog ref={dialog} onCancel={() => setModal(null)}>
        <div id="panel">
          <div className="dialog-head">
            <h2>
              {modal === "activity" ? "Ticket & activity" : "Case information"}
            </h2>
            <button aria-label="Close" onClick={() => setModal(null)}>
              ×
            </button>
          </div>
          {modal === "details" && thread && details(thread.item)}
          {modal === "activity" && thread && (
            <>
              {ticketDetails(thread.item)}
              <SessionHistory
                key={thread.item.id}
                item={thread.item}
                messages={thread.messages}
              />
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
      </dialog>
    </>
  );
}
