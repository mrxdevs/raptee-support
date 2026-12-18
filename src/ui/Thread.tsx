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
  if (role === "rider")
    messages = messages.filter((m) => m.kind === "agent" || m.kind === "rider");
  const [note, setNote] = useState(false),
    [drafts, setDrafts] = useState({ reply: "", note: "" }),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [quick, setQuick] = useState(false);
  const [quote, setQuote] = useState<Message | null>(null);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  function reply(m: Message) {
    setNote(false);
    setQuote(m);
    requestAnimationFrame(() => input.current?.focus());
  }
  const log = useRef<HTMLDivElement>(null);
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
    request = useRef({
      body: "",
      note: false,
      key: "",
      replyTo: undefined as string | undefined,
    });
  const mode = note ? "note" : "reply",
    body = drafts[mode],
    staff = role === "agent";
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [messages.length]);
  useEffect(() => {
    if (!item.id || !log.current) return;
    const incoming = messages.filter(
      (m) => m.kind === (staff ? "rider" : "agent") && !m.read_at,
    );
    if (!incoming.length) return;
    const pending = new Set(incoming.map((m) => m.id));
    function ack(ids: string[], read: boolean) {
      for (let i = 0; i < ids.length; i += 100)
        void api("conversations/" + item.id, "POST", {
          type: "receipt",
          ids: ids.slice(i, i + 100),
          read,
        })
          .then(() => {
            if (read) refresh();
          })
          .catch(() => {});
    }
    ack(
      incoming.filter((m) => !m.delivered_at).map((m) => m.id),
      false,
    );
    // Opening a thread at its latest bubble reads through earlier messages, even
    // when the latest bubble is our own. Hidden tabs and collapsed chats never read.
    const root = log.current;
    const sequence = new Map(messages.map((m) => [m.id, m.seq]));
    function through(seq: number) {
      const last = incoming.findLast((m) => m.seq <= seq && pending.has(m.id));
      if (!last) return;
      for (const m of incoming) if (m.seq <= last.seq) pending.delete(m.id);
      ack([last.id], true);
    }
    function focused() {
      return (
        document.visibilityState === "visible" &&
        document.hasFocus() &&
        root.getClientRects().length > 0
      );
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!focused()) return;
        let last = 0;
        for (const entry of entries)
          if (entry.isIntersecting && entry.intersectionRatio > 0)
            last = Math.max(last, sequence.get(entry.target.id) ?? 0);
        through(last);
      },
      { threshold: [0, 0.01] },
    );
    const bubbles = root.querySelectorAll(".msg:not(.note)");
    function watch() {
      observer.disconnect();
      for (const el of bubbles) observer.observe(el);
    }
    watch();
    window.addEventListener("focus", watch);
    document.addEventListener("visibilitychange", watch);
    return () => {
      observer.disconnect();
      window.removeEventListener("focus", watch);
      document.removeEventListener("visibilitychange", watch);
    };
  }, [messages, item.id, staff, refresh]);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim() || busy) return;
    setBusy(true);
    setError("");
    const replyTo = note ? undefined : quote?.id;
    if (
      request.current.replyTo !== replyTo ||
      request.current.body !== body ||
      request.current.note !== note
    )
      request.current = { body, note, replyTo, key: crypto.randomUUID() };
    try {
      await api(
        item.id ? "conversations/" + item.id : "conversations",
        "POST",
        {
          ...request.current,
          ...(!item.id ? { vin_no: item.vin_no ?? null } : {}),
          type: "message",
        },
      );
      if (!note) setQuote(null);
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
        {!staff ? (
          <div className="section-title">
            <h2>
              {messages.findLast((m) => m.kind === "agent")?.author ||
                item.owner ||
                "Raptee.HV support"}{" "}
              {item.unread ? (
                <span className="unread">{item.unread}</span>
              ) : null}
            </h2>
          </div>
        ) : (
          <>
            {" "}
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
              {item.cs_id && (item.vin_no || "General support") + " · "}
              {staff ? item.subject : item.owner || "Awaiting an agent"}
            </div>
            {staff && (
              <div className="thread-tools">
                <button onClick={activity}>
                  {item.owner || "Unassigned"} ↗
                </button>
                <button onClick={activity}>Ticket & activity</button>
                {["New", "In progress"].includes(item.status) && (
                  <button
                    className="primary"
                    disabled={busyAction}
                    onClick={() =>
                      action(item.status === "New" ? "claim" : "resolve")
                    }
                  >
                    {item.status === "New"
                      ? "Claim case"
                      : "Propose resolution"}
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
      <div ref={log} className="history" role="log" aria-label="Conversation">
        <div className="date">Conversation history</div>
        {messages.map((m) => {
          const own = m.kind === role,
            parent =
              m.quote ??
              (m.reply_to
                ? messages.find((p) => p.id === m.reply_to && p.kind !== "note")
                : null);
          const state = m.read_at
            ? "Read"
            : m.delivered_at
              ? "Delivered"
              : "Sent";
          return (
            <div
              id={m.id}
              key={m.id}
              className={"msg " + m.kind + (own ? " outgoing" : "")}
              onTouchStart={(e) => {
                const t = e.touches[0];
                swipe.current = { x: t.clientX, y: t.clientY };
              }}
              onTouchEnd={(e) => {
                const t = e.changedTouches[0],
                  start = swipe.current;
                swipe.current = null;
                if (
                  start &&
                  m.kind !== "note" &&
                  t.clientX - start.x > 55 &&
                  Math.abs(t.clientY - start.y) < 35
                )
                  reply(m);
              }}
            >
              {m.kind === "note" ? (
                <div className="by">Internal note · {m.author}</div>
              ) : (
                !own && <div className="by">{m.author}</div>
              )}
              <div className="bubble">
                {parent && (
                  <button
                    type="button"
                    className="quote"
                    onClick={() =>
                      document
                        .getElementById(parent.id)
                        ?.scrollIntoView({ block: "center" })
                    }
                  >
                    <b>{parent.kind === role ? "You" : parent.author}</b>
                    {parent.body.slice(0, 140)}
                  </button>
                )}
                {m.body}
              </div>
              <div className="time">
                {new Date(m.created_at).toLocaleString(undefined, {
                  month: "short",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
                {own && (
                  <span
                    className={"ticks " + state}
                    aria-label={state}
                    title={state}
                  >
                    {m.delivered_at ? "✓✓" : "✓"}
                    <span className="receipt-text">{state}</span>
                  </span>
                )}
                {m.kind !== "note" && (
                  <button
                    className="reply-link"
                    type="button"
                    onClick={() => reply(m)}
                  >
                    ↩ Reply
                  </button>
                )}
              </div>
            </div>
          );
        })}
        <div ref={end} />
      </div>
      <form id="composer" onSubmit={submit}>
        {staff && (
          <div className="compose-tabs">
            {(staff ? [false, true] : [false]).map((n) => (
              <button
                key={String(n)}
                type="button"
                aria-pressed={note === n}
                className={note === n ? "active" : ""}
                onClick={() => setNote(n)}
              >
                {n
                  ? "Internal note"
                  : staff
                    ? "Public reply"
                    : "Message support"}
              </button>
            ))}
          </div>
        )}
        {!note && quote && (
          <div className="quote">
            <button
              type="button"
              style={{ float: "right" }}
              aria-label="Cancel reply"
              onClick={() => setQuote(null)}
            >
              ×
            </button>
            <b>{quote.kind === role ? "You" : quote.author}</b>
            {quote.body.slice(0, 120)}
          </div>
        )}
        <textarea
          ref={input}
          aria-label="Message"
          maxLength={4000}
          disabled={busy}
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
          <button disabled={busy || !body.trim()} className="primary">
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
