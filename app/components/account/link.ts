/**
 * Which saved plan the builder's draft belongs to, and the hand-over of a saved plan to the builder.
 * Storage that is blocked or full is ignored: the worst case is "Save as new". Browser only.
 */
import { readPlanFile, writePlanFile } from "../../../src/plan/file.ts";
import type { Plan } from "../../../src/types.ts";

export const LINK_KEY = "factlock.saved";
export const OPEN_KEY = "factlock.open";
export const LINK_EVENT = "factlock.link";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const ID = /^[A-Za-z0-9_-]{1,100}$/;
let cleared = 0;

/** Grows each time a link is dropped, so a save that finishes late doesn't put it back. */
export const linkVersion = () => cleared;

function announce() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(LINK_EVENT));
}

export function readLink(store: Store = localStorage): string | undefined {
  try {
    const id = store.getItem(LINK_KEY);
    return id && ID.test(id) ? id : undefined;
  } catch {
    return;
  }
}

export function writeLink(id: string, store: Store = localStorage): void {
  try {
    if (ID.test(id)) store.setItem(LINK_KEY, id);
  } catch {}
  announce();
}

/** With an id, drops the link only if it points to that plan. */
export function clearLink(id?: string, store: Store = localStorage): void {
  try {
    if (id !== undefined && store.getItem(LINK_KEY) !== id) return;
    cleared++;
    store.removeItem(LINK_KEY);
  } catch {}
  announce();
}

/** Throws when the plan can't be stored, so the caller doesn't open an unchanged builder. */
export function handOver(id: string, plan: Plan, store: Store = sessionStorage): void {
  store.setItem(OPEN_KEY, JSON.stringify({ id, plan: writePlanFile(plan) }));
}

/** The plan handed over, once. */
export function takeOver(store: Store = sessionStorage): { id: string; plan: Plan } | undefined {
  try {
    const text = store.getItem(OPEN_KEY);
    if (!text) return;
    store.removeItem(OPEN_KEY);
    const { id, plan } = JSON.parse(text);
    const found = readPlanFile(plan);
    return typeof id === "string" && ID.test(id) && found.ok ? { id, plan: found.plan } : undefined;
  } catch {
    return;
  }
}
