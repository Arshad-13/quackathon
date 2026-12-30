const MINUTE_MS = 60_000;

// Sliding windows. Their global limits also bound the number of stored visitor records.
export function rateLimit(overall: number, perVisitor: number, now: () => number) {
  const accepted: { visitor: string; at: number }[] = [];
  return (visitor: string): number | undefined => {
    const time = now();
    while (accepted.length && accepted[0].at <= time - MINUTE_MS) accepted.shift();
    const own = accepted.filter((entry) => entry.visitor === visitor);
    const globalWait = accepted.length >= overall ? accepted[0].at + MINUTE_MS - time : 0;
    const visitorWait = own.length >= perVisitor ? own[0].at + MINUTE_MS - time : 0;
    const wait = Math.max(globalWait, visitorWait);
    if (wait > 0) return Math.ceil(wait / 1000);
    accepted.push({ visitor, at: time });
    return undefined;
  };
}
