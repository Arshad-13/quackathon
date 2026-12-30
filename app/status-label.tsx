import type { Status } from "../src/types.ts";

export const STATUS_WORDS: Record<Status, string> = {
  holds: "Holds",
  at_risk: "At risk",
  broken: "Broken",
  unchecked: "Couldn't check",
};

export function StatusLabel({ status }: { status: Status }) {
  return <span className="status" data-status={status}>{STATUS_WORDS[status]}</span>;
}
