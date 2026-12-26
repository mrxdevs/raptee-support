export function sessionDuration(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}

export function dayLabel(date: Date, now = new Date()) {
  if (date.toDateString() === now.toDateString()) return "Today";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
}

export const replyThreshold = 55;

export function inboxDate(date: Date, now = new Date()) {
  const day = dayLabel(date, now);
  if (day !== "Today") return day;
  return "Today · " + date.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function swipeOffset(own: boolean, dx: number, dy: number) {
  const direction = own ? -1 : 1;
  const distance = direction * dx;
  if (Math.abs(dy) >= 35 || distance <= Math.max(4, Math.abs(dy))) return 0;
  const extra = Math.max(0, distance - replyThreshold);
  return (
    direction * (Math.min(distance, replyThreshold) + Math.min(20, extra / 4))
  );
}

export function swipeReply(own: boolean, dx: number, dy: number) {
  return Math.abs(swipeOffset(own, dx, dy)) >= replyThreshold;
}
