export const commentaryIdentity = ({ matchId, cycleId, seq }) => JSON.stringify([matchId, cycleId, seq]);

export const mergeCommentaryEntries = (current, incoming) => {
  const entries = new Map(current.map((entry) => [commentaryIdentity(entry), entry]));
  for (const entry of incoming) {
    if (
      typeof entry?.matchId !== "string" ||
      !Number.isSafeInteger(entry.cycleId) ||
      !Number.isSafeInteger(entry.seq) ||
      typeof entry.text !== "string" ||
      !entry.text.trim()
    ) continue;
    entries.set(commentaryIdentity(entry), { ...entry, text: entry.text.trim() });
  }
  return [...entries.values()].sort((a, b) => a.seq - b.seq).slice(-100);
};
