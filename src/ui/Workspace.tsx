"use client";
import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import type { Actor, Role, Ticket } from "../chat/types";
import { AgentNavigation, SectionPanel, type Section } from "./AgentPanels";
import CustomerContext from "./CustomerContext";
import { Thread } from "./Thread";
import { useInbox } from "./useInbox";
import { api } from "./api";
type Session = { actor: Actor | null; preview: boolean };
export default function Workspace({
  surface,
  embedded = false,
}: {
  surface: Role;
  embedded?: boolean;
}) {
  const [session, setSession] = useState<Session | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    api<Session>("session")
      .then(setSession)
      .catch((e) => setError(e.message));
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
          {active && (
            <>
              <span className="avatar staff">{active.name.slice(0, 1)}</span>
              <button onClick={logout}>Sign out</button>
            </>
          )}
        </div>
      </header>
      {error && <div role="alert">{error}</div>}
      {active ? (
        <Inbox key={active.sub} actor={active} preview={!!session?.preview} />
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
function Inbox({ actor, preview }: { actor: Actor; preview: boolean }) {
  const [section, setSection] = useState<Section>("Inbox");
  const [selected, setSelected] = useState<string | null>(null),
    [tab, setTab] = useState("All"),
    [search, setSearch] = useState(""),
    [mobile, setMobile] = useState(false);
  const [modal, setModal] = useState<"details" | "create" | "activity" | null>(
      null,
    ),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const composerRef = useRef<{ insertDraft: (text: string) => void }>(null);
  const dialog = useRef<HTMLDialogElement>(null),
    createRequest = useRef({ body: "", subject: "", key: "" });
  const {
      items,
      thread,
      error: networkError,
      ready,
      refresh,
      offset,
      setOffset,
    } = useInbox(selected),
    staff = actor.role === "agent";
  useEffect(() => {
    if (modal) dialog.current?.showModal();
    else dialog.current?.close();
  }, [modal]);
  const visible = items.filter(
    (c) =>
      (tab === "All" || (tab === "Mine" ? c.owner === actor.name : !c.owner)) &&
      [c.ref, c.subject, c.customer]
        .join(" ")
        .toLowerCase()
        .includes(search.toLowerCase()),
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
  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget),
      subject = String(data.get("subject")).trim(),
      body = String(data.get("body")).trim();
    if (!subject || !body) return;
    setBusy(true);
    setError("");
    if (
      createRequest.current.subject !== subject ||
      createRequest.current.body !== body
    )
      createRequest.current = { subject, body, key: crypto.randomUUID() };
    try {
      const { id } = await api<{ id: string }>(
        "conversations",
        "POST",
        createRequest.current,
      );
      createRequest.current.key = "";
      createRequest.current.body = "";
      setSelected(id);
      setMobile(true);
      setModal(null);
      refresh();
    } catch (e) {
      setError((e as Error).message);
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
          <div className="verified">Signed-in rider</div>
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
        {staff && <AgentNavigation section={section} choose={setSection} />}
        {staff && section !== "Inbox" && (
          <SectionPanel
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
              setSelected(id);
              setMobile(true);
              setSection("Inbox");
            }}
          />
        )}
        <aside id="queue">
          <div className="title">
            <div className="eyebrow">
              {staff ? "SUPPORT WORKSPACE" : "RIDER SUPPORT"}
            </div>
            <h1>{staff ? "Inbox" : "My cases"}</h1>
            {!staff && (
              <button
                className="primary wide"
                onClick={() => setModal("create")}
              >
                Start a case
              </button>
            )}
          </div>
          <label className="search">
            <input
              placeholder="Search conversations"
              aria-label="Search conversations"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          {staff && (
            <div className="filters">
              {["All", "Mine", "Unassigned"].map((t) => (
                <button
                  className={tab === t ? "active" : ""}
                  key={t}
                  onClick={() => setTab(t)}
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
                  <strong>{staff ? c.customer : c.subject}</strong>
                  <small>{staff ? c.subject : c.ref}</small>
                  <em>
                    {c.channel} · {c.status}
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
              {modal === "create"
                ? "New support case"
                : modal === "activity"
                  ? "Ticket & activity"
                  : "Case information"}
            </h2>
            <button aria-label="Close" onClick={() => setModal(null)}>
              ×
            </button>
          </div>
          {modal === "details" && thread && details(thread.item)}
          {modal === "activity" && thread && (
            <>
              {ticketDetails(thread.item)}
              <h3>Conversation activity</h3>
              <ol className="activity-list">
                {thread.messages.map((m) => (
                  <li key={m.id}>
                    <b>
                      {m.author} ·{" "}
                      {m.kind === "note" ? "Internal note" : "Message"}
                    </b>
                    <p>{m.body}</p>
                    <small>{new Date(m.created_at).toLocaleString()}</small>
                  </li>
                ))}
              </ol>
            </>
          )}
          {modal === "create" && (
            <form className="new-case" onSubmit={create}>
              <label>
                Subject
                <input name="subject" required maxLength={100} />
              </label>
              <label>
                Message
                <textarea
                  name="body"
                  required
                  maxLength={4000}
                  className="rider-input"
                />
              </label>
              <button className="primary" disabled={busy}>
                Start chat
              </button>
            </form>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
      </dialog>
    </>
  );
}
