import { sessionCode, sessionRange } from "./Feedback";
import { useEffect, useRef, useState } from "react";
import type { CompletedSession, Message, Ticket } from "../chat/types";
import { api } from "./api";
import { sessionDuration } from "./conversation";
import { ChatMedia } from "./ChatMedia";
import { MentionText } from "./Mentions";

export function SessionClock({
  item,
  refresh,
}: {
  item: Ticket;
  refresh: () => void;
}) {
  const session = item.active_session;
  const confirmation = useRef<HTMLDialogElement>(null);
  const [elapsed, setElapsed] = useState(session?.elapsed_ms ?? 0);
  const [ending, setEnding] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!session) return;
    // Reconcile with the server after sleep, reconnects and tab switches.
    const base = performance.now() - session.elapsed_ms;
    const tick = () => setElapsed(performance.now() - base);
    tick();
    const interval = setInterval(tick, 250);
    return () => clearInterval(interval);
  }, [session]);

  async function end() {
    if (!session || ending) return;
    setEnding(true);
    setError("");
    try {
      await api("conversations/" + item.id, "POST", {
        type: "end-session",
        sessionId: session.id,
      });
    } catch (e) {
      setError((e as Error).message);
      setEnding(false);
    } finally {
      refresh();
    }
  }

  return (
    <>
      <button
        type="button"
        className="session-clock"
        disabled={!session || ending}
        onClick={() => confirmation.current?.showModal()}
        aria-haspopup="dialog"
        title={
          session
            ? "End chat session and save duration"
            : "Starts on the next customer message"
        }
        aria-label={
          session
            ? "End chat session and save duration"
            : "Waiting for a customer message"
        }
      >
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="14" r="8" />
          <path d="M10 2h4m-2 0v4m6 2 2-2m-8 4v4l3 2" />
        </svg>
        <span role="timer">{sessionDuration(session ? elapsed : 0)}</span>
        {session && <strong>{ending ? "Saving…" : "End"}</strong>}
      </button>
      {session && (
        <dialog
          ref={confirmation}
          className="end-confirm"
          aria-labelledby="end-title"
        >
          <h2 id="end-title">End this chat session?</h2>
          <p>
            The clock will stop and save the duration for {item.customer}. The
            ticket stays open. The next customer message starts a new session.
          </p>
          <form method="dialog">
            <button type="submit" autoFocus>
              Keep running
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => {
                confirmation.current?.close();
                void end();
              }}
            >
              End session
            </button>
          </form>
        </dialog>
      )}
      {error && <small role="alert">{error}</small>}
    </>
  );
}

export function SessionHistory({
  item,
  messages,
}: {
  item: Ticket;
  messages: Message[];
}) {
  const [rows, setRows] = useState<CompletedSession[]>();
  const [selected, setSelected] = useState<CompletedSession | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    api<CompletedSession[]>(
      "conversations/" + item.id + "/sessions",
      "GET",
      undefined,
      controller.signal,
    ).then(
      (data) => {
        if (!controller.signal.aborted) setRows(data);
      },
      (e) => {
        if (!controller.signal.aborted) setError(e.message);
      },
    );
    return () => controller.abort();
  }, [item.id, item.active_session?.id]);
  return (
    <section>
      <h3>Chat sessions</h3>
      {error ? (
        <p role="alert">{error}</p>
      ) : !rows ? (
        <small>Loading sessions…</small>
      ) : !rows.length ? (
        <small>No completed sessions yet.</small>
      ) : (
        <ul className="session-history">
          {rows.map((row) => {
            const f = item.feedback?.find((x) => x.session_id === row.id);
            return (
              <li key={row.id}>
                <button
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => setSelected(row)}
                >
                  <span className="session-summary">
                    <b>Session {sessionCode(row.session_no)}</b>
                    <time>{sessionDuration(row.duration_ms)}</time>
                  </span>
                  <small>{sessionRange(row)}</small>
                  <span className="session-summary">
                    <small>Ended by {row.agent_name}</small>
                    <span className="view-session">View chat →</span>
                  </span>
                  {f && (
                    <span className="session-score">
                      {f.rating ? "★ " + f.rating + "/5" : "Feedback requested"}
                      {f.comment && " · " + f.comment}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {selected && (
        <SessionChat
          session={selected}
          messages={messages}
          onClose={() => setSelected(null)}
        />
      )}
    </section>
  );
}

function SessionChat({
  session,
  messages,
  onClose,
}: {
  session: CompletedSession;
  messages: Message[];
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState(false);
  const code = sessionCode(session.session_no);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const ids = new Set(session.message_ids);
  const chat = messages.filter((m) => ids.has(m.id) && m.kind !== "note");
  return (
    <dialog
      ref={dialog}
      className="session-chat"
      aria-labelledby="session-title"
      onClose={onClose}
    >
      <header className="dialog-head">
        <div>
          <div className="session-heading">
            <h2 id="session-title">Session chat</h2>
            <button
              type="button"
              className="copy-code"
              title="Copy session ID"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(code);
                  setCopied(true);
                } catch {
                  window.prompt("Copy session ID", code);
                }
              }}
            >
              {code}{" "}
              <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
            </button>
          </div>
          <small>
            {sessionRange(session)} · {sessionDuration(session.duration_ms)}
          </small>
        </div>
        <button
          type="button"
          onClick={() => dialog.current?.close()}
          aria-label="Close session chat"
        >
          ×
        </button>
      </header>
      <div className="history" tabIndex={0}>
        {chat.length === 0 && <p>No messages in this session.</p>}
        {chat.map((m) => {
          const date = new Date(m.created_at);
          return (
            <div className={`msg ${m.kind}`} key={m.id}>
              <div className="by">
                {m.author}
                {m.kind === "agent" && " · Agent"}
              </div>
              <div className="bubble">
                {m.quote && ids.has(m.quote.id) && (
                  <div className="quote">
                    <b>{m.quote.author}</b>
                    {m.quote.kind === "agent" ? (
                      <MentionText text={m.quote.body} />
                    ) : (
                      m.quote.body
                    )}
                  </div>
                )}
                {m.expired ? (
                  "Attachment expired"
                ) : m.content ? (
                  <ChatMedia
                    content={m.content}
                    message={m.id}
                    agent={m.kind === "agent"}
                  />
                ) : m.kind === "agent" ? (
                  <MentionText text={m.body} />
                ) : (
                  m.body
                )}
              </div>
              <div className="time">
                {m.edited_at && <span>Edited </span>}
                <time dateTime={m.created_at} title={date.toLocaleString()}>
                  {date.toLocaleTimeString(undefined, {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </time>
              </div>
            </div>
          );
        })}
      </div>
    </dialog>
  );
}
