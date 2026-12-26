import { useEffect, useState, type KeyboardEvent, type RefObject } from "react";
import { mentionAt, mentionParts, type MentionAgent } from "../chat/mentions";
import { api } from "./api";

export function MentionText({ text }: { text: string }) {
  if (!text.includes("@")) return text;
  return mentionParts(text).map((part, i) =>
    i % 2 ? (
      <span className="agent-mention" key={i}>
        {part.slice(1)}
      </span>
    ) : (
      part
    ),
  );
}

export function useAgentMentions(
  input: RefObject<HTMLTextAreaElement | null>,
  enabled: boolean,
  body: string,
  change: (text: string) => void,
) {
  const [caret, setCaret] = useState<number | null>(null);
  const [agents, setAgents] = useState<MentionAgent[]>();
  const [index, setIndex] = useState(0);
  const [failed, setFailed] = useState(false);
  const token = enabled && caret !== null ? mentionAt(body, caret) : null;
  const open = !!token;
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setFailed(false);
    api<MentionAgent[]>("v1/mentions", "GET", undefined, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setAgents(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [open]);

  const matches = token
    ? (agents?.filter(
        ({ name, handle }) =>
          handle.includes(token.query) ||
          name.toLowerCase().includes(token.query),
      ) ?? [])
    : [];
  const active = Math.min(index, matches.length - 1);
  function track(el: HTMLTextAreaElement) {
    if (!enabled) return;
    setCaret(el.selectionStart === el.selectionEnd ? el.selectionStart : null);
    setIndex(0);
  }
  function choose(agent: MentionAgent) {
    const el = input.current;
    if (!token || !el) return;
    const after = body.slice(token.end);
    const prefix = body.slice(0, token.start) + "@" + agent.handle;
    const space = /^[\s.,!?;:)]/.test(after) ? "" : " ";
    if (prefix.length + space.length + after.length > el.maxLength) return;
    change(prefix + space + after);
    setCaret(null);
    requestAnimationFrame(() => {
      el.focus();
      const pos = prefix.length + space.length;
      el.setSelectionRange(pos, pos);
    });
  }
  function keyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (
      !open ||
      e.nativeEvent.isComposing ||
      e.shiftKey ||
      e.metaKey ||
      e.altKey ||
      e.ctrlKey
    )
      return false;
    if (e.key === "Escape") setCaret(null);
    else if (matches.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      const next =
        (active + (e.key === "ArrowDown" ? 1 : -1) + matches.length) %
        matches.length;
      setIndex(next);
      document
        .getElementById("mention-" + next)
        ?.scrollIntoView({ block: "nearest" });
    } else if (matches.length && (e.key === "Enter" || e.key === "Tab")) {
      if (!e.repeat) choose(matches[active]);
    } else if (e.key !== "Enter" || agents || failed) return false;
    e.preventDefault();
    return true;
  }
  const menu = open && (
    <div className="mention-menu">
      <div className="mention-heading">Mention an agent</div>
      <div id="agent-options" role="listbox" aria-label="Agents">
        {matches.map((agent, i) => (
          <button
            type="button"
            role="option"
            id={"mention-" + i}
            aria-selected={active === i}
            tabIndex={-1}
            key={agent.handle}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => choose(agent)}
          >
            <b>{agent.name}</b>
            <span>@{agent.handle}</span>
          </button>
        ))}
      </div>
      {!matches.length && (
        <div role="status">
          {failed
            ? "Agent list unavailable"
            : !agents
              ? "Loading agents…"
              : "No matching agents"}
        </div>
      )}
    </div>
  );
  return { menu, track, keyDown, close: () => setCaret(null), active };
}
