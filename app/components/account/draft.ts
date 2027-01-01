/**
 * The builder's draft and the saved plan it came from, kept as one value so they can't come apart,
 * and the hand-over of a saved plan to the builder. Each tab only ever saves over the plan that its own
 * content was opened from. Browser only, apart from the storage passed in.
 */
import { readPlanFile, writePlanFile } from "../../../src/plan/file.ts";
import type { Plan } from "../../../src/types.ts";
import { DRAFT_KEY, draftDiffers } from "../results/check.ts";

export const OPEN_KEY = "factlock.open";
export const UNLINK_EVENT = "factlock.unlink";

/** `revision` is the one the draft was opened from, or last saved as. */
export type SavedLink = { id: string; revision: number };
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const ID = /^[A-Za-z0-9_-]{1,100}$/;

function asLink(value: unknown): SavedLink | undefined {
  const { id, revision } = (value ?? {}) as Record<string, unknown>;
  return typeof id === "string" && ID.test(id) && Number.isSafeInteger(revision)
    ? { id, revision: revision as number }
    : undefined;
}

function parse(text: string | null): Record<string, unknown> | undefined {
  try {
    const value = JSON.parse(text ?? "");
    return typeof value === "object" && value !== null ? value : undefined;
  } catch {
    return;
  }
}

/** A plan file with one more key, which everything that reads a plan ignores. */
export function draftText(plan: Plan, link?: SavedLink): string {
  return writePlanFile(link ? ({ ...plan, saved: link } as Plan) : plan);
}

export const readDraftLink = (text: string | null) => asLink(parse(text)?.saved);

/** The link of the stored draft, but only if the draft still is this plan. */
export function linkFor(text: string | null, plan: Plan): SavedLink | undefined {
  return text === null || draftDiffers(text, plan) ? undefined : readDraftLink(text);
}

function content(text: string | null) {
  const value = parse(text);
  if (!value) return text;
  const { saved: _, ...plan } = value;
  return JSON.stringify(plan);
}

/**
 * One builder tab's hold on the shared draft. It writes only over what it last read or wrote, so another
 * tab's work is never replaced unasked, and it never takes over another tab's link.
 */
export function draftSession(store: Store) {
  let seen: string | null = null;
  let link: SavedLink | undefined;
  // Changes whenever another plan takes over the draft, so a late save can't claim it.
  let version = 0;
  const read = () => store.getItem(DRAFT_KEY);
  function unlink(id?: string) {
    if (!link || (id !== undefined && link.id !== id)) return;
    link = undefined;
    version++;
  }
  /** False when another tab has changed the draft. */
  function sync(): boolean {
    const now = read();
    if (now === seen || now === null) return true;
    // Only the link was dropped, by signing out or deleting the plan. That can't overwrite anything.
    if (readDraftLink(now) || content(now) !== content(seen)) return false;
    seen = now;
    unlink();
    return true;
  }
  function write(plan: Plan): boolean {
    if (!sync()) return false;
    const text = draftText(plan, link);
    store.setItem(DRAFT_KEY, text);
    seen = text;
    return true;
  }
  return {
    get link() {
      return link;
    },
    /** Takes the stored draft and its link as this tab's own. */
    open(): string | null {
      seen = read();
      link = readDraftLink(seen);
      version++;
      return seen;
    },
    sync,
    write,
    unlink,
    /** Another plan takes over the draft. */
    replace(plan: Plan, next?: SavedLink): boolean {
      link = next;
      version++;
      return write(plan);
    },
    /** The person chose this tab's draft over the other tab's. */
    keep(plan: Plan): boolean {
      seen = read();
      return write(plan);
    },
    /** Call before saving. The answer is false if another plan has since taken over the draft. */
    begin() {
      const then = version;
      return (next: SavedLink): boolean => {
        if (then !== version) return false;
        link = next;
        return true;
      };
    },
  };
}

/** Call before saving a plan shown outside the builder. Links the draft only if it hasn't changed since. */
export function beginRelink(plan: Plan, store: Store) {
  const before = store.getItem(DRAFT_KEY);
  return (link: SavedLink): void => {
    if (before === null || draftDiffers(before, plan) || store.getItem(DRAFT_KEY) !== before) return;
    store.setItem(DRAFT_KEY, draftText(plan, link));
  };
}

/**
 * Can another plan take over the draft without asking? Only if the draft is the untouched example, or the
 * saved plan it is linked to still holds the same content. The link alone proves nothing. Anything that
 * goes wrong, or takes too long, counts as "no", and so does a draft that changed in the meantime.
 */
export async function nothingToLose({
  plan,
  link,
  example,
  savedCopy,
  unchanged,
  ms = 3000,
}: {
  plan: Plan;
  link?: SavedLink;
  example: Plan;
  savedCopy: (id: string) => Promise<Plan>;
  unchanged: () => boolean;
  ms?: number;
}): Promise<boolean> {
  const draft = writePlanFile(plan);
  let same = !draftDiffers(draft, example);
  if (!same && link) {
    try {
      const copy = await new Promise<Plan | undefined>((done, fail) => {
        const timer = setTimeout(done, ms, undefined);
        savedCopy(link.id)
          .then(done, fail)
          .finally(() => clearTimeout(timer));
      });
      same = !!copy && !draftDiffers(draft, copy);
    } catch {}
  }
  return same && unchanged();
}

/** Drops the stored draft's link: the person signed out, or that plan (any plan without an id) is gone. */
export function unlinkDraft(id?: string, store?: Store): void {
  try {
    const box = store ?? localStorage;
    const value = parse(box.getItem(DRAFT_KEY));
    const link = asLink(value?.saved);
    if (value && link && (id === undefined || link.id === id)) {
      const { saved: _, ...plan } = value;
      box.setItem(DRAFT_KEY, writePlanFile(plan as Plan));
    }
  } catch {}
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(UNLINK_EVENT, { detail: id }));
}

/** Throws when the plan can't be stored, so the caller doesn't open an unchanged builder. */
export function handOver(link: SavedLink, plan: Plan, store: Store = sessionStorage): void {
  store.setItem(OPEN_KEY, JSON.stringify({ link, plan: writePlanFile(plan) }));
}

/** The plan handed over, once. */
export function takeOver(store: Store = sessionStorage): { link: SavedLink; plan: Plan } | undefined {
  try {
    const text = store.getItem(OPEN_KEY);
    if (!text) return;
    store.removeItem(OPEN_KEY);
    const value = JSON.parse(text);
    const link = asLink(value.link);
    const found = readPlanFile(value.plan);
    return link && found.ok ? { link, plan: found.plan } : undefined;
  } catch {
    return;
  }
}
