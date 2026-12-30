import type { Value } from "../../../src/types.ts";

/**
 * At most 2 decimals, unless rounding would move the value onto or across its limit.
 * The same rule as `shown` in src/cli.ts.
 */
export function shown(value: number, limit: Value): number {
  const rounded = Number(value.toFixed(2));
  const sameSide = typeof limit === "number" && Math.sign(rounded - limit) === Math.sign(value - limit);
  return sameSide ? rounded : value;
}
