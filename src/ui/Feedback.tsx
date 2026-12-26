import { useEffect, useState } from "react";
import type { CompletedSession, Feedback, Ticket } from "../chat/types";
import { api } from "./api";

export const sessionCode = (num: number) => "S-" + String(num).padStart(5, "0");
export function sessionRange(row: CompletedSession) {
  const from = new Date(row.started_at),
    to = new Date(row.ended_at);
  const date = (d: Date) =>
    d.toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  const time = (d: Date) =>
    d.toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
    });
  return (
    date(from) +
    " · " +
    time(from) +
    " – " +
    (date(from) === date(to) ? "" : date(to) + " · ") +
    time(to)
  );
}

export function FeedbackTemplate({
  item,
  refresh,
  close,
}: {
  item: Ticket;
  refresh: () => void;
  close: () => void;
}) {
  const [show, setShow] = useState(false),
    [rows, setRows] = useState<CompletedSession[]>(),
    [choice, setChoice] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const active = item.active_session?.id;
  useEffect(() => {
    if (!show) return;
    const ctrl = new AbortController();
    api<CompletedSession[]>(
      "conversations/" + item.id + "/sessions",
      "GET",
      undefined,
      ctrl.signal,
    )
      .then((data) => {
        if (!ctrl.signal.aborted) {
          setRows(data);
          setChoice((previous) => previous || active || data[0]?.id || "");
        }
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) setError(e.message);
      });
    return () => ctrl.abort();
  }, [show, item.id, active]);
  const requested = item.feedback?.find((f) => f.session_id === choice);
  async function send() {
    setBusy(true);
    setError("");
    try {
      await api("conversations/" + item.id, "POST", {
        type: "request-feedback",
        sessionId: choice,
      });
      refresh();
      close();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!show)
    return (
      <button
        type="button"
        className="feedback-option"
        onClick={() => setShow(true)}
      >
        <span aria-hidden="true">☆</span> Request feedback{" "}
        <span aria-hidden="true">›</span>
      </button>
    );
  return (
    <div className="feedback-template">
      <div className="picker-head">
        <strong>Choose a session for feedback</strong>
        <button type="button" disabled={busy} onClick={() => setShow(false)}>
          Back
        </button>
      </div>
      {rows && (active || rows.length > 0) ? (
        <>
          <div
            className="session-options"
            role="radiogroup"
            aria-label="Session for feedback"
          >
            {[
              ...(item.active_session ? [item.active_session] : []),
              ...rows,
            ].map((r) => {
              const response = item.feedback?.find(
                (f) => f.session_id === r.id,
              );
              return (
                <label key={r.id}>
                  <input
                    type="radio"
                    name="feedback-session"
                    disabled={busy}
                    checked={choice === r.id}
                    onChange={() => setChoice(r.id)}
                  />
                  <span>
                    <b>{sessionCode(r.session_no)}</b>
                    <small>
                      {"ended_at" in r ? sessionRange(r) : "Current session"}
                    </small>
                  </span>
                  {response && (
                    <small>
                      {response.rating ? "★ " + response.rating + "/5" : "Sent"}
                    </small>
                  )}
                </label>
              );
            })}
          </div>
          {requested ? (
            <small>
              {requested.rating ? "Feedback received" : "Request already sent"}
            </small>
          ) : (
            <button
              type="button"
              className="primary"
              disabled={busy || !choice}
              onClick={send}
            >
              {busy ? "Sending…" : "Send feedback request"}
            </button>
          )}
        </>
      ) : (
        !error && (
          <small>{rows ? "No sessions yet" : "Loading sessions…"}</small>
        )
      )}
      {error && <small role="alert">{error}</small>}
    </div>
  );
}

export function FeedbackCard({
  feedback: f,
  staff,
  caseId,
  refresh,
}: {
  feedback: Feedback;
  staff: boolean;
  caseId: string;
  refresh: () => void;
}) {
  const [rating, setRating] = useState(0),
    [comment, setComment] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [sent, setSent] = useState(false);
  const done = !!f.rating || sent;
  async function submit() {
    setBusy(true);
    setError("");
    try {
      await api("conversations/" + caseId, "POST", {
        type: "submit-feedback",
        sessionId: f.session_id,
        rating,
        comment,
      });
      setSent(true);
      refresh();
    } catch (e) {
      setError((e as Error).message);
      refresh();
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="feedback-card" data-done={done}>
      {staff && f.session_no && <small>{sessionCode(f.session_no)}</small>}
      <strong>
        {done
          ? staff
            ? "Customer feedback"
            : "Thanks for your feedback"
          : "How was your support experience?"}
      </strong>
      <div className="rating-stars" role="group" aria-label="Session rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            type="button"
            key={n}
            aria-label={n + (n === 1 ? " star" : " stars")}
            aria-pressed={n === (f.rating ?? rating)}
            disabled={busy || staff || done}
            onClick={() => setRating(n)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M12 2 15 9 22 9.5 16.5 14.5 18.5 22 12 18 5.5 22 7.5 14.5 2 9.5 9 9Z"
                fill={n <= (f.rating ?? rating) ? "currentColor" : "none"}
                stroke="currentColor"
                strokeLinejoin="round"
                strokeWidth="2"
              />
            </svg>
          </button>
        ))}
      </div>
      {done ? (
        <>{(f.comment ?? comment) && <span>{f.comment ?? comment}</span>}</>
      ) : staff ? (
        <small>Waiting for the rider’s feedback</small>
      ) : (
        <>
          <label>
            <textarea
              aria-label="Optional feedback"
              placeholder="Let us know..."
              maxLength={100}
              disabled={busy}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
            />
            <small>{comment.length}/100</small>
          </label>
          <button
            type="button"
            className="primary"
            disabled={busy || !rating}
            onClick={submit}
          >
            {busy ? "Submitting…" : "Submit feedback"}
          </button>
          {error && <small role="alert">{error}</small>}
        </>
      )}
    </div>
  );
}
