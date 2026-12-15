import { useEffect, useState, useCallback } from "react";
import { api } from "./api";
import type { Ticket, Message } from "../chat/types";
export function useInbox(selected: string | null) {
  const [items, setItems] = useState<Ticket[]>([]),
    [thread, setThread] = useState<{
      item: Ticket;
      messages: Message[];
    } | null>(null);
  const [error, setError] = useState(""),
    [revision, setRevision] = useState(0),
    [offset, setOffset] = useState(0),
    [ready, setReady] = useState(false);
  const refresh = useCallback(() => setRevision((n) => n + 1), []);
  useEffect(() => {
    const feed = new EventSource("/api/events");
    let timer: ReturnType<typeof setTimeout>;
    feed.onmessage = () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, 100);
    };
    return () => {
      feed.close();
      clearTimeout(timer);
    };
  }, [refresh]);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const rows = await api<Ticket[]>(
          "conversations?offset=" + offset,
          "GET",
          undefined,
          controller.signal,
        );
        if (!controller.signal.aborted) {
          setItems(rows);
          setReady(true);
          setError("");
        }
      } catch (e) {
        if (!controller.signal.aborted) setError((e as Error).message);
      }
      if (!controller.signal.aborted) timer = setTimeout(poll, 5000);
    }
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [offset, revision]);
  const id = selected || items[0]?.id;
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
          page = await api<{ item: Ticket; messages: Message[] }>(
            "conversations/" + id + "?after=" + cursor,
            "GET",
            undefined,
            controller.signal,
          );
          messages = messages.concat(page.messages);
          cursor = messages.at(-1)?.seq || 0;
        } while (page.messages.length === 100 && !controller.signal.aborted);
        if (!controller.signal.aborted)
          setThread({ item: page.item, messages });
      } catch (e) {
        if (!controller.signal.aborted) setError((e as Error).message);
      }
      if (!controller.signal.aborted) timer = setTimeout(poll, 2000);
    }
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [id, revision]);
  return {
    items,
    thread: thread?.item.id === id ? thread : null,
    error,
    refresh,
    offset,
    setOffset,
    ready,
  };
}
