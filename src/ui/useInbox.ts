import { useEffect, useState, useCallback, useRef } from "react";
import { api } from "./api";
import type { Ticket, Message, Device, TypingNotice } from "../chat/types";

// Keep the in-flight response and coalesce events received during it into
// one immediate follow-up. A busy inbox must never starve a conversation.
export function scheduleSync(
  listeners: Set<() => void>,
  poll: () => Promise<void>,
  interval: number,
) {
  let running = false,
    pending = false,
    stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  function sync() {
    if (stopped) return;
    if (running) {
      pending = true;
      return;
    }
    clearTimeout(timer);
    running = true;
    pending = false;
    void poll().finally(() => {
      running = false;
      if (stopped) return;
      if (pending) sync();
      else timer = setTimeout(sync, interval);
    });
  }
  listeners.add(sync);
  sync();
  return () => {
    stopped = true;
    listeners.delete(sync);
    clearTimeout(timer);
  };
}

export function useInbox(
  selected: string | null,
  role: "agent" | "rider",
  filter = "All",
  code = "",
) {
  const [items, setItems] = useState<Ticket[]>([]),
    [thread, setThread] = useState<{
      item: Ticket;
      messages: Message[];
    } | null>(null);
  const [devices, setDevices] = useState<Device[]>([]);
  const [typing, setTyping] = useState<TypingNotice[]>([]);
  const typingTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  // null awaits a choice, empty string selects general support.
  const [vin, setVin] = useState<string | null>(null);
  const [error, setError] = useState(""),
    [listeners] = useState(() => new Set<() => void>()),
    [offset, setOffset] = useState(0),
    [ready, setReady] = useState(false);
  const refresh = useCallback(
    () => listeners.forEach((sync) => sync()),
    [listeners],
  );
  useEffect(() => {
    const feed = new EventSource("/api/events?surface=" + role);
    feed.onopen = refresh;
    window.addEventListener("focus", refresh);
    feed.onmessage = (event) => {
      let notice: TypingNotice;
      try {
        notice = JSON.parse(event.data) as TypingNotice;
      } catch {
        refresh();
        return;
      }
      if (
        notice?.type !== "typing" ||
        typeof notice.case_id !== "string" ||
        typeof notice.sub !== "string" ||
        typeof notice.typing !== "boolean"
      ) {
        refresh();
        return;
      }
      const key = `${notice.case_id}:${notice.sub}`;
      const previous = typingTimers.current.get(key);
      if (previous) clearTimeout(previous);
      typingTimers.current.delete(key);
      if (notice.typing) {
        setTyping((current) => [
          ...current.filter((item) => `${item.case_id}:${item.sub}` !== key),
          notice,
        ]);
        typingTimers.current.set(
          key,
          setTimeout(() => {
            typingTimers.current.delete(key);
            setTyping((current) =>
              current.filter((item) => `${item.case_id}:${item.sub}` !== key),
            );
          }, 4500),
        );
      } else {
        setTyping((current) =>
          current.filter((item) => `${item.case_id}:${item.sub}` !== key),
        );
      }
    };
    return () => {
      window.removeEventListener("focus", refresh);
      feed.close();
      for (const timer of typingTimers.current.values()) clearTimeout(timer);
      typingTimers.current.clear();
    };
  }, [refresh, role]);
  useEffect(() => {
    const controller = new AbortController();
    async function poll() {
      try {
        const result = await api<
          Ticket[] | { items: Ticket[]; devices: Device[] }
        >(
          "conversations?offset=" +
            offset +
            (role === "rider"
              ? "&include=devices"
              : "&filter=" +
                encodeURIComponent(filter) +
                "&code=" +
                encodeURIComponent(code)),
          "GET",
          undefined,
          controller.signal,
        );
        if (!controller.signal.aborted) {
          const rows = Array.isArray(result) ? result : result.items;
          if (!Array.isArray(result)) {
            const bikes = result.devices;
            setDevices(bikes);
            setVin((current) => {
              if (current === "") return "";
              if (current && bikes.some((d) => d.vin_no === current))
                return current;
              if (!bikes.length) return "";
              return current === null && bikes.length === 1
                ? bikes[0].vin_no
                : null;
            });
          }
          setItems(rows);
          for (const row of rows)
            if (row.pending?.length)
              void api("conversations/" + row.id, "POST", {
                type: "receipt",
                ids: row.pending,
                read: false,
              }).catch(() => {});
          setReady(true);
          setError("");
        }
      } catch (e) {
        if (!controller.signal.aborted) {
          if (role === "rider") {
            setReady(false);
            setThread(null);
            setItems([]);
          }
          setError((e as Error).message);
        }
      }
    }
    const stop = scheduleSync(listeners, poll, role === "rider" ? 15000 : 3000);
    return () => {
      stop();
      controller.abort();
    };
  }, [offset, listeners, role, filter, code]);
  const current =
    role === "rider"
      ? items.find((row) => (row.vin_no ?? "") === vin)
      : undefined;
  const id = selected || current?.id;
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    let cursor = 0,
      lastSync = 0;
    let messages: Message[] = [];
    async function poll() {
      try {
        // Recover receipts outside the server's 30-second delta window.
        const started = Date.now();
        if (started - lastSync > 25000) {
          cursor = 0;
          messages = [];
        }
        let page;
        do {
          page = await api<{
            item: Ticket;
            messages: Message[];
            receipts: Pick<
              Message,
              | "id"
              | "delivered_at"
              | "read_at"
              | "recipients"
              | "body"
              | "edited_at"
            >[];
          }>(
            "conversations/" + id + "?after=" + cursor,
            "GET",
            undefined,
            controller.signal,
          );
          if (page.receipts?.length) {
            const changed = new Map(page.receipts.map((r) => [r.id, r]));
            messages = messages.map((m) => {
              const updated = changed.get(m.id),
                parent = m.quote && changed.get(m.quote.id);
              if (!updated && !parent) return m;
              return {
                ...m,
                ...updated,
                quote:
                  parent && m.quote
                    ? { ...m.quote, body: parent.body.slice(0, 140) }
                    : m.quote,
              };
            });
          }
          messages = messages.concat(page.messages);
          const customer = page.item.customer;
          if (
            messages.some(
              (m) =>
                (m.kind === "rider" && m.author !== customer) ||
                (m.quote?.kind === "rider" && m.quote.author !== customer),
            )
          ) {
            messages = messages.map((m) => ({
              ...m,
              author: m.kind === "rider" ? customer : m.author,
              quote:
                m.quote?.kind === "rider"
                  ? { ...m.quote, author: customer }
                  : m.quote,
            }));
          }
          cursor = messages.at(-1)?.seq || 0;
        } while (page.messages.length === 100 && !controller.signal.aborted);
        lastSync = started;
        if (!controller.signal.aborted)
          setThread({ item: page.item, messages });
      } catch (e) {
        if (!controller.signal.aborted) {
          setThread(null);
          setError((e as Error).message);
        }
      }
    }
    const stop = scheduleSync(listeners, poll, role === "rider" ? 10000 : 2000);
    return () => {
      stop();
      controller.abort();
    };
  }, [id, listeners, role]);
  return {
    items,
    devices,
    vin,
    setVin,
    current,
    thread: thread?.item.id === id ? thread : null,
    typing,
    error,
    refresh,
    offset,
    setOffset,
    ready,
  };
}
