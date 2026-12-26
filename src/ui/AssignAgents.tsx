import { useRef, useState } from "react";
import type { Ticket } from "../chat/types";
import type { Assignee } from "../chat/directory";
import { api } from "./api";

export function AssignAgents({
  item,
  refresh,
}: {
  item: Ticket;
  refresh: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [agents, setAgents] = useState<Assignee[]>(),
    [ids, setIds] = useState<string[]>([]),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false),
    [version, setVersion] = useState(0),
    [search, setSearch] = useState("");
  async function open() {
    setIds(item.assignee_ids ?? []);
    setSearch("");
    setError("");
    setAgents(undefined);
    setVersion(item.version);
    dialog.current?.showModal();
    try {
      setAgents(
        (await api<Assignee[]>("v1/mentions?include=self")).sort((a, b) =>
          a.name.localeCompare(b.name),
        ),
      );
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function save() {
    setSaving(true);
    setError("");
    try {
      await api("conversations/" + item.id, "POST", {
        type: "assign",
        ids,
        version,
      });
      dialog.current?.close();
      refresh();
    } catch (e) {
      setError((e as Error).message);
      refresh();
    } finally {
      setSaving(false);
    }
  }
  const matches = agents?.filter((a) =>
    a.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <>
      <button
        className="assign-trigger"
        aria-haspopup="dialog"
        aria-label={
          item.owner
            ? "Assign agents. Assigned to " + item.owner
            : "Assign agents"
        }
        title={item.owner ? "Assigned to " + item.owner : "Assign agents"}
        onClick={open}
      >
        {item.owner || "Assign agents"} ▾
      </button>
      <dialog className="assign-dialog" ref={dialog} aria-label="Assign agents">
        <div className="dialog-head">
          <h2>Assign agents</h2>
          <button aria-label="Close" onClick={() => dialog.current?.close()}>
            ×
          </button>
        </div>
        <p>Each selected agent will see this conversation in Mine.</p>
        <input
          type="search"
          aria-label="Search agents"
          placeholder="Search agents"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="assign-list">
          {matches?.map((a) => (
            <label key={a.id}>
              <input
                type="checkbox"
                checked={ids.includes(a.id)}
                onChange={(e) =>
                  setIds(
                    e.target.checked
                      ? [...ids, a.id]
                      : ids.filter((id) => id !== a.id),
                  )
                }
              />
              {a.name}
              {agents?.some(
                (other) => other.id !== a.id && other.name === a.name,
              ) && <small> · {a.id.slice(-6)}</small>}
            </label>
          ))}
          {!matches?.length && !error && (
            <p>{agents ? "No matching agents" : "Loading agents…"}</p>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="assign-actions">
          <button onClick={() => setIds([])} disabled={!ids.length}>
            Clear all
          </button>
          <button
            className="primary"
            onClick={save}
            disabled={saving || !agents}
          >
            {saving
              ? "Saving…"
              : ids.length
                ? "Assign (" + ids.length + ")"
                : "Unassign"}
          </button>
        </div>
      </dialog>
    </>
  );
}
