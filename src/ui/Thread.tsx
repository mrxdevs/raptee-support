import {
  Fragment,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { Message, Ticket, Role, TypingNotice } from "../chat/types";
import { ChatMedia, useMediaDraft } from "./ChatMedia";
import { MessageInfo } from "./MessageInfo";
import { SessionClock } from "./ChatSessions";
import { FeedbackCard, FeedbackTemplate } from "./Feedback";
import { AssignAgents } from "./AssignAgents";
import { MentionText, useAgentMentions } from "./Mentions";
import { api } from "./api";
import {
  dayLabel,
  replyThreshold,
  swipeOffset,
  swipeReply,
} from "./conversation";
export function Thread({
  item,
  messages,
  composerRef,
  action,
  busyAction,
  activity,
  role,
  typing,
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
  typing: TypingNotice[];
  refresh: () => void;
  back: () => void;
  details: () => void;
}) {
  if (role === "rider")
    messages = messages.filter((m) => m.kind === "agent" || m.kind === "rider");
  const media = useMediaDraft(item);
  const [note, setNote] = useState(false),
    [drafts, setDrafts] = useState({ reply: "", note: "" }),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [quick, setQuick] = useState(false);
  const [quote, setQuote] = useState<Message | null>(null);
  const [infoId, setInfoId] = useState("");
  const info = infoId && messages.find((m) => m.id === infoId);
  const hold = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(hold.current), [item.id]);
  const swipe = useRef<{ x: number; y: number; pointer: number } | null>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingActive = useRef(false);
  const typingLastSent = useRef(0);
  function stopTyping() {
    if (typingTimer.current) clearTimeout(typingTimer.current);
    typingTimer.current = null;
    if (!typingActive.current || !item.id) return;
    typingActive.current = false;
    typingLastSent.current = 0;
    void api("conversations/" + item.id, "POST", {
      type: "typing",
      typing: false,
    }).catch(() => {});
  }
  function updateTyping(value: string) {
    if (note || !item.id) return;
    if (!value.trim()) {
      stopTyping();
      return;
    }
    const now = Date.now();
    if (!typingActive.current || now - typingLastSent.current >= 2500) {
      typingActive.current = true;
      typingLastSent.current = now;
      void api("conversations/" + item.id, "POST", {
        type: "typing",
        typing: true,
      }).catch(() => {
        typingActive.current = false;
        typingLastSent.current = 0;
      });
    }
    if (typingTimer.current) clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(stopTyping, 1600);
  }
  useEffect(
    () => () => {
      if (typingTimer.current) clearTimeout(typingTimer.current);
      typingTimer.current = null;
      if (typingActive.current && item.id)
        void api("conversations/" + item.id, "POST", {
          type: "typing",
          typing: false,
        }).catch(() => {});
      typingActive.current = false;
      typingLastSent.current = 0;
    },
    [item.id, note, role],
  );
  function resetSwipe(e: React.PointerEvent<HTMLDivElement>) {
    const start = swipe.current;
    if (start?.pointer !== e.pointerId) return;
    window.clearTimeout(hold.current);
    swipe.current = null;
    const el = e.currentTarget;
    el.style.removeProperty("--swipe-x");
    el.style.removeProperty("--swipe-progress");
    el.removeAttribute("data-swipe");
    return start;
  }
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
      fingerprint: "",
      body: "",
      note: false,
      key: "",
      replyTo: undefined as string | undefined,
    });
  const mode = note ? "note" : "reply",
    body = drafts[mode],
    staff = role === "agent",
    typers = typing.filter(
      (entry) => entry.case_id === item.id && entry.role !== role,
    );
  function editBody(text: string) {
    setDrafts((current) => ({ ...current, [mode]: text }));
    updateTyping(text);
  }
  const mentions = useAgentMentions(input, staff && !busy, body, editBody);
  // Older browsers need explicit sizing on draft edits and width changes.
  useLayoutEffect(() => {
    const el = input.current;
    if (!el || el.hidden || CSS.supports("field-sizing", "content")) return;
    let width = -1;
    const resize = () => {
      const scroll = el.scrollTop;
      el.style.height = "auto";
      el.style.height = el.scrollHeight + "px";
      el.scrollTop = scroll;
    };
    resize();
    const observer = new ResizeObserver(([entry]) => {
      if (width === entry.contentRect.width) return;
      width = entry.contentRect.width;
      resize();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [body, media.mode, note]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [messages.length]);
  useEffect(() => {
    if (!item.id || !log.current) return;
    const incoming = messages.filter(
      (m) =>
        m.kind === (staff ? "rider" : "agent") &&
        (staff ? !m.recipients?.some((p) => p.self && p.read_at) : !m.read_at),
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
      incoming
        .filter((m) =>
          staff ? !m.recipients?.some((p) => p.self) : !m.delivered_at,
        )
        .map((m) => m.id),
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
    function visible() {
      return (
        document.visibilityState === "visible" &&
        root.getClientRects().length > 0
      );
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!visible()) return;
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
    const attached = !note && !!media.mode;
    if (busy || (attached ? !media.canSend : !body.trim())) return;
    if (attached && media.mode !== "location" && body.trim().length > 500) {
      setError("Captions can contain up to 500 characters.");
      return;
    }
    if (!note) stopTyping();
    setBusy(true);
    setError("");
    try {
      const content = attached ? await media.prepare(body) : undefined;
      const fingerprint = JSON.stringify(content ?? null);
      const replyTo = note ? undefined : quote?.id;
      if (
        request.current.fingerprint !== fingerprint ||
        request.current.replyTo !== replyTo ||
        request.current.body !== body ||
        request.current.note !== note
      )
        request.current = {
          fingerprint,
          body,
          note,
          replyTo,
          key: crypto.randomUUID(),
        };
      await api(
        item.id ? "conversations/" + item.id : "conversations",
        "POST",
        {
          key: request.current.key,
          replyTo,
          note,
          ...(content ? { content } : { body }),
          ...(!item.id ? { vin_no: item.vin_no ?? null } : {}),
          type: "message",
        },
      );
      if (!note) {
        setQuote(null);
        media.clear();
      }
      request.current.key = "";
      request.current.fingerprint = "";
      request.current.body = "";
      if (!attached || media.mode !== "location")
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
      {info && (
        <MessageInfo
          key={info.id}
          message={info}
          customer={item.customer}
          caseId={item.id}
          feedback={!!item.feedback?.some((f) => f.message_id === info.id)}
          close={() => setInfoId("")}
          refresh={refresh}
        />
      )}
      <div id="heading">
        {!staff ? (
          <>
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
            <div className="sub">
              {item.vin_no
                ? `${item.customer ? item.customer + " · " : ""}Shared with all riders who have access to this vehicle`
                : "General support · Private to your account"}
            </div>
          </>
        ) : (
          <>
            {" "}
            <button className="mobile-back" onClick={back}>
              ‹ Inbox
            </button>
            <div className="section-title">
              <h2>{staff ? item.customer : item.subject}</h2>
              {staff && <AssignAgents item={item} refresh={refresh} />}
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
                {item.customer_phone ? (
                  <a
                    className="call-rider"
                    href={`tel:${item.customer_phone}`}
                    aria-label={`Call last rider at ${item.customer_phone}`}
                    title={`Call last rider · ${item.customer_phone}`}
                  >
                    <svg
                      width="15"
                      height="15"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M5 3h4l2 5-3 2a16 16 0 0 0 6 6l2-3 5 2v4a2 2 0 0 1-2 2C10 21 3 14 3 5a2 2 0 0 1 2-2Z" />
                    </svg>
                    Call
                  </a>
                ) : (
                  <button disabled title="No verified phone number">
                    Call
                  </button>
                )}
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
                <SessionClock
                  key={item.active_session?.id ?? "idle"}
                  item={item}
                  refresh={refresh}
                />
              </div>
            )}
          </>
        )}
      </div>
      <div ref={log} className="history" role="log" aria-label="Conversation">
        {messages.map((m, index) => {
          const date = new Date(m.created_at);
          const firstOfDay =
            !index ||
            new Date(messages[index - 1].created_at).toDateString() !==
              date.toDateString();
          const feedback = item.feedback?.find((f) => f.message_id === m.id);
          const own = m.mine,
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
            <Fragment key={m.id}>
              {firstOfDay && <div className="date">{dayLabel(date)}</div>}
              <div
                id={m.id}
                className={
                  "msg " +
                  (staff && m.kind === "agent" && !own ? "teammate" : m.kind) +
                  (own ? " outgoing" : "")
                }
                onContextMenu={(e) => {
                  if (
                    m.kind === "note" ||
                    (e.target as HTMLElement).closest(
                      "button,input,textarea,a,video,audio",
                    )
                  )
                    return;
                  e.preventDefault();
                  window.clearTimeout(hold.current);
                  setInfoId(m.id);
                }}
                onPointerDown={(e) => {
                  if (
                    swipe.current ||
                    !e.isPrimary ||
                    e.button !== 0 ||
                    m.kind === "note" ||
                    (e.target as HTMLElement).closest(
                      "button,a,audio,video,input,textarea,.feedback-card",
                    )
                  )
                    return;
                  hold.current = window.setTimeout(() => {
                    swipe.current = null;
                    setInfoId(m.id);
                  }, 550);
                  swipe.current = {
                    x: e.clientX,
                    y: e.clientY,
                    pointer: e.pointerId,
                  };
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                  const start = swipe.current;
                  if (start?.pointer !== e.pointerId) return;
                  if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8)
                    window.clearTimeout(hold.current);
                  else return;
                  const x = swipeOffset(
                    own,
                    e.clientX - start.x,
                    e.clientY - start.y,
                  );
                  const el = e.currentTarget;
                  const progress = Math.min(1, Math.abs(x) / replyThreshold);
                  el.dataset.swipe = progress === 1 ? "ready" : "dragging";
                  el.style.setProperty("--swipe-x", x + "px");
                  el.style.setProperty("--swipe-progress", String(progress));
                }}
                onPointerCancel={resetSwipe}
                onLostPointerCapture={resetSwipe}
                onPointerUp={(e) => {
                  const start = resetSwipe(e);
                  if (
                    start &&
                    swipeReply(own, e.clientX - start.x, e.clientY - start.y)
                  )
                    reply(m);
                }}
              >
                {m.kind === "note" ? (
                  <div className="by">Internal note · {m.author}</div>
                ) : (
                  !own && (
                    <div className="by">
                      {m.author}
                      {staff && m.kind === "agent" && " · Agent"}
                    </div>
                  )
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
                      <b>{parent.mine ? "You" : parent.author}</b>
                      {parent.kind === "agent" ? (
                        <MentionText text={parent.body.slice(0, 140)} />
                      ) : (
                        parent.body.slice(0, 140)
                      )}
                    </button>
                  )}
                  {feedback ? (
                    <FeedbackCard
                      feedback={feedback}
                      staff={staff}
                      caseId={item.id}
                      refresh={refresh}
                    />
                  ) : m.expired ? (
                    "Attachment expired"
                  ) : m.content ? (
                    <ChatMedia
                      content={m.content}
                      message={m.id}
                      agent={m.kind === "agent"}
                    />
                  ) : m.kind !== "rider" ? (
                    <MentionText text={m.body} />
                  ) : (
                    m.body
                  )}
                </div>
                <div className="time">
                  {m.edited_at && (
                    <span title={new Date(m.edited_at).toLocaleString()}>
                      Edited{" "}
                    </span>
                  )}
                  <time
                    dateTime={date.toISOString()}
                    title={date.toLocaleString()}
                  >
                    {date.toLocaleTimeString(undefined, {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </time>
                  {m.kind !== "note" && (
                    <button
                      className="message-details"
                      type="button"
                      aria-label="Message info"
                      title="Message info"
                      onClick={() => setInfoId(m.id)}
                    >
                      •••
                    </button>
                  )}
                  {own && (
                    <span
                      className={"ticks " + state}
                      aria-label={state}
                      title={state}
                    >
                      {m.delivered_at ? "✓✓" : "✓"}
                    </span>
                  )}
                </div>
              </div>
            </Fragment>
          );
        })}
        <div ref={end} />
      </div>
      <form id="composer" onSubmit={submit}>
        {mentions.menu}
        <div className="typing-status" role="status">
          {typers.length > 0 && (
            <>
              <span className="typing-dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <span>
                {typers.map((entry) => entry.name).join(", ")}{" "}
                {typers.length > 1 ? "are typing…" : "is typing…"}
              </span>
            </>
          )}
        </div>
        {staff && (
          <div className="compose-tabs">
            {(staff ? [false, true] : [false]).map((n) => (
              <button
                key={String(n)}
                type="button"
                aria-pressed={note === n}
                className={note === n ? "active" : ""}
                disabled={busy || !!media.mode}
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
            <b>{quote.mine ? "You" : quote.author}</b>
            {quote.kind === "agent" ? (
              <MentionText text={quote.body.slice(0, 120)} />
            ) : (
              quote.body.slice(0, 120)
            )}
          </div>
        )}
        {!note && media.controls(busy)}
        {error && <p role="alert">{error}</p>}
        <div className="compose-actions">
          {!note && !media.mode && (
            <button
              type="button"
              aria-expanded={media.menu}
              aria-controls={media.menu ? "attachment-options" : undefined}
              ref={media.trigger}
              aria-label="Attach"
              title="Attach"
              className="compose-icon"
              disabled={busy}
              onClick={() => {
                setQuick(false);
                media.toggle();
              }}
            >
              <svg
                width="21"
                height="21"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M18 9v7a6 6 0 0 1-12 0V6a4 4 0 0 1 8 0v10a2 2 0 0 1-4 0V7" />
              </svg>
            </button>
          )}
          {!note && media.popup}
          {staff && !note && media.mode !== "location" && (
            <button
              type="button"
              className="compose-icon"
              aria-label="Quick replies"
              title="Quick replies"
              aria-expanded={quick}
              onClick={() => setQuick(!quick)}
            >
              <svg
                width="21"
                height="21"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinejoin="round"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M6 3h12a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-8l-6 4v-5a3 3 0 0 1-1-2V6a3 3 0 0 1 3-3Z M7 8h10M7 13h6" />
              </svg>
            </button>
          )}
          <textarea
            rows={1}
            ref={input}
            aria-label="Message"
            aria-autocomplete={staff ? "list" : undefined}
            aria-controls={mentions.menu ? "agent-options" : undefined}
            aria-activedescendant={
              mentions.active >= 0 ? "mention-" + mentions.active : undefined
            }
            onBlur={mentions.close}
            onClick={(e) => mentions.track(e.currentTarget)}
            onKeyUp={(e) => {
              if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key))
                mentions.track(e.currentTarget);
            }}
            hidden={!note && media.mode === "location"}
            maxLength={!note && media.mode ? 500 : 4000}
            disabled={busy}
            placeholder={
              note
                ? "Write a private team note…"
                : media.mode
                  ? "Add a caption…"
                  : staff
                    ? "Write a message or @mention an agent…"
                    : "Write a message…"
            }
            value={body}
            title="Enter to send · Shift+Enter for a new line"
            onKeyDown={(e) => {
              if (mentions.keyDown(e)) return;
              if (
                e.key !== "Enter" ||
                e.shiftKey ||
                e.altKey ||
                e.ctrlKey ||
                e.metaKey ||
                e.nativeEvent.isComposing ||
                e.nativeEvent.keyCode === 229
              )
                return;
              e.preventDefault();
              if (!e.repeat) e.currentTarget.form?.requestSubmit();
            }}
            onChange={(e) => {
              editBody(e.currentTarget.value);
              mentions.track(e.currentTarget);
            }}
          />
          {!note && !media.mode && !body.trim() ? (
            <button
              key="voice"
              type="button"
              className="primary chat-action"
              title="Record voice message"
              aria-label="Record voice message"
              disabled={busy}
              onClick={media.record}
            >
              <svg
                viewBox="0 0 24 24"
                width="23"
                height="23"
                aria-hidden="true"
                fill="currentColor"
              >
                <rect x="9" y="2" width="6" height="13" rx="3" />
                <path
                  d="M5 11a7 7 0 0 0 14 0M12 18v4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          ) : (
            <button
              key="send"
              type="submit"
              aria-label={note ? "Save note" : "Send message"}
              title={note ? "Save note" : "Send message"}
              disabled={
                busy || (!note && media.mode ? !media.canSend : !body.trim())
              }
              className={note ? "primary" : "primary chat-action"}
            >
              {note ? (
                "Save note"
              ) : (
                <svg
                  viewBox="0 0 24 24"
                  width="23"
                  height="23"
                  aria-hidden="true"
                  fill="currentColor"
                >
                  <path d="M2 3.2 22 12 2 20.8 2 14l13-2-13-2Z" />
                </svg>
              )}
            </button>
          )}
        </div>
        {quick && !note && (
          <div id="suggestions">
            {staff && (
              <FeedbackTemplate
                item={item}
                refresh={refresh}
                close={() => setQuick(false)}
              />
            )}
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
