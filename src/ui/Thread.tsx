import { useEffect, useImperativeHandle, useRef, useState } from "react";
import type { Message, Ticket, Role } from "../chat/types";
import { api } from "./api";
export function Thread({
  item,
  messages,
  composerRef,
  action,
  busyAction,
  activity,
  role,
  refresh,
  back,
  details,
}: {
  item: Ticket;
  messages: Message[];
  composerRef: React.RefObject<{ insertDraft: (text: string) => void } | null>;
  action: (type: string) => void;
  busyAction: boolean;
  activity: () => void;
  role: Role;
  refresh: () => void;
  back: () => void;
  details: () => void;
}) {
  const [note, setNote] = useState(false),
    [drafts, setDrafts] = useState({ reply: "", note: "" }),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [quick, setQuick] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(
    composerRef,
    () => ({
      insertDraft(text) {
        setNote(false);
        setDrafts((d) => ({
          ...d,
          reply: d.reply.includes(text)
            ? d.reply
            : [d.reply, text].filter(Boolean).join("\n\n"),
        }));
        requestAnimationFrame(() => input.current?.focus());
      },
    }),
    [],
  );
  const end = useRef<HTMLDivElement>(null),
    request = useRef({ body: "", note: false, key: "" });
  const mode = note ? "note" : "reply",
    body = drafts[mode],
    staff = role === "agent";
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [messages.length]);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim() || busy) return;
    setBusy(true);
    setError("");
    if (request.current.body !== body || request.current.note !== note)
      request.current = { body, note, key: crypto.randomUUID() };
    try {
      await api("conversations/" + item.id, "POST", {
        ...request.current,
        type: "message",
      });
      request.current.key = "";
      request.current.body = "";
      setDrafts((d) => ({ ...d, [mode]: "" }));
      refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div id="heading">
        <button className="mobile-back" onClick={back}>
          ‹ Inbox
        </button>
        <div className="section-title">
          <h2>{staff ? item.customer : item.subject}</h2>
          <span className="chip">{item.status}</span>
          <button className="context-open" onClick={details}>
            Details
          </button>
        </div>
        <div className="sub">
          {item.ref} · {item.channel} ·{" "}
          {staff ? item.subject : item.owner || "Awaiting an agent"}
        </div>
        {staff && (
          <div className="thread-tools">
            <button onClick={activity}>{item.owner || "Unassigned"} ↗</button>
            <button onClick={activity}>Ticket & activity</button>
            {["New", "In progress"].includes(item.status) && (
              <button
                className="primary"
                disabled={busyAction}
                onClick={() =>
                  action(item.status === "New" ? "claim" : "resolve")
                }
              >
                {item.status === "New" ? "Claim case" : "Propose resolution"}
              </button>
            )}
          </div>
        )}
      </div>
      <div className="history" role="log" aria-label="Conversation">
        <div className="date">Conversation history</div>
        {messages.map((m) => (
          <div key={m.id} className={"msg " + m.kind}>
            <div className="by">
              {m.kind === "note" ? "Internal note · Team only" : m.author}
            </div>
            <div className="bubble">{m.body}</div>
            <div className="time">
              {new Date(m.created_at).toLocaleString(undefined, {
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </div>
          </div>
        ))}
        <div ref={end} />
      </div>
      <form id="composer" onSubmit={submit}>
        <div className="compose-tabs">
          {(staff ? [false, true] : [false]).map((n) => (
            <button
              key={String(n)}
              type="button"
              aria-pressed={note === n}
              className={note === n ? "active" : ""}
              onClick={() => setNote(n)}
            >
              {n ? "Internal note" : staff ? "Public reply" : "Message support"}
            </button>
          ))}
        </div>
        <textarea
          ref={input}
          aria-label="Message"
          maxLength={4000}
          disabled={busy || (!note && item.status === "Closed")}
          placeholder={note ? "Write a private team note…" : "Write a message…"}
          value={body}
          onChange={(e) => setDrafts({ ...drafts, [mode]: e.target.value })}
        />
        {error && <p role="alert">{error}</p>}
        <div className="compose-actions">
          {staff && !note ? (
            <button type="button" onClick={() => setQuick(!quick)}>
              Quick replies
            </button>
          ) : (
            <span />
          )}
          <button
            disabled={
              busy || !body.trim() || (!note && item.status === "Closed")
            }
            className="primary"
          >
            {note ? "Save note" : "Send message ↑"}
          </button>
        </div>
        {quick && !note && (
          <div id="suggestions">
            {[
              "Could you share the message on your display?",
              "Thank you. I’ll check with the service team.",
            ].map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  setDrafts({ ...drafts, reply: s });
                  setQuick(false);
                }}
              >
                {s}
              </button>
            ))}
          </div>
        )}
      </form>
    </>
  );
}
