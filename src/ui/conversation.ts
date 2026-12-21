export function dayLabel(date: Date, now = new Date()) {
  if (date.toDateString() === now.toDateString()) return "Today";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export const replyThreshold = 55;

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
