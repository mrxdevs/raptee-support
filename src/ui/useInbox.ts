import { useEffect, useState, useCallback } from "react";
import { api } from "./api";
import type { Ticket, Message, Device } from "../chat/types";
export function useInbox(selected: string | null, role: "agent" | "rider") {
  const [items, setItems] = useState<Ticket[]>([]),
    [thread, setThread] = useState<{
      item: Ticket;
      messages: Message[];
    } | null>(null);
  const [devices, setDevices] = useState<Device[]>([]);
  // null awaits a choice, empty string selects general support.
  const [vin, setVin] = useState<string | null>(null);
  const [error, setError] = useState(""),
    [revision, setRevision] = useState(0),
    [offset, setOffset] = useState(0),
    [ready, setReady] = useState(false);
  const refresh = useCallback(() => setRevision((n) => n + 1), []);
  useEffect(() => {
    const feed = new EventSource("/api/events?surface=" + role);
    let timer: ReturnType<typeof setTimeout>;
    feed.onopen = refresh;
    window.addEventListener("focus", refresh);
    feed.onmessage = () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, 100);
    };
    return () => {
      window.removeEventListener("focus", refresh);
      feed.close();
      clearTimeout(timer);
    };
  }, [refresh, role]);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const result = await api<
          Ticket[] | { items: Ticket[]; devices: Device[] }
        >(
          "conversations?offset=" +
            offset +
            (role === "rider" ? "&include=devices" : ""),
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
      if (!controller.signal.aborted)
        timer = setTimeout(poll, role === "rider" ? 15000 : 3000);
    }
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [offset, revision, role]);
  const current =
    role === "rider"
      ? items.find((row) => (row.vin_no ?? "") === vin)
      : undefined;
  const id = selected || current?.id;
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>,
      cursor = 0;
    let messages: Message[] = [];
    async function poll() {
      try {
        let page;
        do {
          page = await api<{
            item: Ticket;
            messages: Message[];
            receipts: Pick<Message, "id" | "delivered_at" | "read_at">[];
          }>(
            "conversations/" + id + "?after=" + cursor,
            "GET",
            undefined,
            controller.signal,
          );
          if (page.receipts?.length) {
            const changed = new Map(page.receipts.map((r) => [r.id, r]));
            messages = messages.map((m) =>
              changed.has(m.id) ? { ...m, ...changed.get(m.id) } : m,
            );
          }
          messages = messages.concat(page.messages);
          cursor = messages.at(-1)?.seq || 0;
        } while (page.messages.length === 100 && !controller.signal.aborted);
        if (!controller.signal.aborted)
          setThread({ item: page.item, messages });
      } catch (e) {
        if (!controller.signal.aborted) {
          setThread(null);
          setError((e as Error).message);
        }
      }
      if (!controller.signal.aborted)
        timer = setTimeout(poll, role === "rider" ? 10000 : 2000);
    }
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [id, revision, role]);
  return {
    items,
    devices,
    vin,
    setVin,
    current,
    thread: thread?.item.id === id ? thread : null,
    error,
    refresh,
    offset,
    setOffset,
    ready,
  };
}
