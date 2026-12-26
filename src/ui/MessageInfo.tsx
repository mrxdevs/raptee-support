import { useEffect, useRef, useState } from "react";
import type { Message } from "../chat/types";
import { api } from "./api";

export function MessageInfo({
  message: m,
  caseId,
  feedback,
  customer,
  close,
  refresh,
}: {
  message: Message;
  caseId: string;
  feedback: boolean;
  customer: string;
  close: () => void;
  refresh: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState(m.body),
    [editing, setEditing] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const deadline = Date.parse(m.created_at) + 900000;
  const [expired, setExpired] = useState(() => Date.now() >= deadline);
  useEffect(() => {
    dialog.current?.showModal();
    const timer = window.setTimeout(
      () => setExpired(true),
      Math.max(0, deadline - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [deadline]);
  const canEdit = m.mine && !feedback && !m.content && !m.expired && !expired;
  async function save() {
    setBusy(true);
    try {
      await api("conversations/" + caseId, "POST", {
        type: "edit",
        messageId: m.id,
        body: text.trim(),
      });
      refresh();
      close();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="message-info"
      aria-labelledby="info-title"
      onClose={close}
    >
      <div className="dialog-head">
        <h2 id="info-title">{editing ? "Edit message" : "Message info"}</h2>
        <button type="button" aria-label="Close message info" onClick={close}>
          ×
        </button>
      </div>
      {editing ? (
        <>
          <textarea
            ref={(el) => {
              if (el && document.activeElement !== el) el.focus();
            }}
            maxLength={4000}
            value={text}
            aria-label="Edit message"
            disabled={busy}
            onChange={(e) => setText(e.target.value)}
          />
          {expired && <small>The 15-minute edit window has ended.</small>}
          {error && <p role="alert">{error}</p>}
          <div className="edit-actions">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setEditing(false);
                setText(m.body);
                setError("");
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="primary"
              disabled={
                !canEdit || busy || !text.trim() || text.trim() === m.body
              }
              onClick={save}
            >
              Save changes
            </button>
          </div>
        </>
      ) : (
        <>
          <small>
            {m.author} · {new Date(m.created_at).toLocaleString()}
          </small>
          <p>{m.body}</p>
          {m.edited_at && (
            <small>Edited {new Date(m.edited_at).toLocaleString()}</small>
          )}
          {(["read_at", "delivered_at"] as const).map((key) => {
            const people =
              m.kind === "agent"
                ? []
                : (m.recipients ?? []).filter((p) => p[key]);
            const original = m[key];
            const legacy =
              original &&
              !people.some((p) => Date.parse(p[key]!) === Date.parse(original));
            return (
              <section key={key}>
                <b>{key === "read_at" ? "Read by" : "Delivered to"}</b>
                {people.map((p, i) => (
                  <div key={i}>
                    {m.kind === "agent" ? customer : p.name}
                    <small>{new Date(p[key]!).toLocaleString()}</small>
                  </div>
                ))}
                {legacy && (
                  <div>
                    {m.kind === "agent"
                      ? customer
                      : "Support team · name unavailable"}
                    <small>{new Date(original).toLocaleString()}</small>
                  </div>
                )}
                {!original && !people.length && <div>Pending</div>}
              </section>
            );
          })}
          {canEdit && (
            <button
              className="primary"
              type="button"
              onClick={() => setEditing(true)}
            >
              Edit message
            </button>
          )}
        </>
      )}
    </dialog>
  );
}
