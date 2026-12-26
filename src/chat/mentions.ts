export type MentionAgent = { name: string; handle: string };

// Use display names so a mention in a public reply never inserts a staff email.
export function mentionDirectory(
  agents: { id: string; name: string }[],
  self: string,
) {
  const used = new Set<string>();
  const result: MentionAgent[] = [];
  for (const { id, name } of agents) {
    const base =
      name
        .normalize("NFKC")
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}]/gu, "") || "agent";
    let handle = base;
    for (let i = 2; used.has(handle); i++) handle = base + i;
    used.add(handle);
    if (id !== self) result.push({ name, handle });
  }
  return result.sort((a, b) => a.name.localeCompare(b.name));
}

export function mentionAt(text: string, caret: number) {
  const match = /(?:^|[\s([{])@([\p{L}\p{M}\p{N}_-]*)$/u.exec(
    text.slice(0, caret),
  );
  if (!match) return null;
  const rest = text.slice(caret).match(/^[\p{L}\p{M}\p{N}_-]*/u)![0];
  return {
    start: caret - match[1].length - 1,
    end: caret + rest.length,
    query: match[1].toLowerCase(),
  };
}

export function mentionParts(text: string) {
  return text.split(
    /(?<![^\s([{])(@[\p{L}\p{N}_][\p{L}\p{M}\p{N}_-]*)(?![\p{L}\p{M}\p{N}_-]|\.[\p{L}\p{N}])/gu,
  );
}
