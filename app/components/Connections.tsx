"use client";
import { useEffect, useRef, useState } from "react";
import { checkers } from "../../src/checkers/index.ts";
import type { Plan, CheckResult } from "../../src/types.ts";
import { Badge, CheckIcon } from "./checks";
import s from "./connections.module.css";

type Props = {
  plan: Plan;
  results?: CheckResult[];
  focus?: string;
  select: (id: string) => void;
  connect?: (from: string, to: string) => void;
};
export function Connections({ plan, results, focus, select, connect }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState("");
  const [paths, setPaths] = useState<{ from: string; to: string; d: string }[]>([]);
  const active = hover || focus;
  const drag = useRef("");
  useEffect(() => {
    const root = ref.current!;
    const nodes = Array.from(root.querySelectorAll<HTMLButtonElement>("button[data-node]"));
    const byId = new Map(nodes.map((node) => [node.dataset.node!, node]));
    function draw() {
      const rect = root.getBoundingClientRect();
      setPaths(
        plan.parts.flatMap((part) =>
          part.dependsOn.map((from) => {
            const a = byId.get(from)!.getBoundingClientRect(),
              b = byId.get(part.id)!.getBoundingClientRect();
            const same = Math.abs(a.left - b.left) < 5;
            const x = a.right - rect.left,
              y = a.top + a.height / 2 - rect.top;
            const u = (same ? b.right : b.left) - rect.left,
              v = b.top + b.height / 2 - rect.top;
            const mid = same ? x + 28 : (x + u) / 2;
            return { from, to: part.id, d: `M${x},${y} C${mid},${y} ${mid},${v} ${u},${v}` };
          }),
        ),
      );
    }
    const observer = new ResizeObserver(draw);
    observer.observe(root);
    nodes.forEach((n) => observer.observe(n));
    draw();
    return () => observer.disconnect();
  }, [plan]);
  const linked = new Set([active]);
  if (active) {
    // Follow each direction separately so siblings don't get highlighted.
    for (const forward of [true, false]) {
      const visited = new Set([active]);
      for (let i = 0; i < plan.parts.length; i++)
        for (const { from, to } of paths) {
          if (visited.has(forward ? from : to)) visited.add(forward ? to : from);
        }
      visited.forEach((id) => linked.add(id));
    }
  }
  function bindings(id: string) {
    return {
      "data-node": id,
      "aria-pressed": id === focus,
      draggable: !!connect,
      onDragStart: () => {
        drag.current = id;
      },
      onDragEnd: () => {
        drag.current = "";
      },
      onMouseEnter: () => setHover(id),
      onMouseLeave: () => setHover(""),
      onClick: () => select(id),
      style: { opacity: active && !linked.has(id) ? 0.5 : 1 },
    };
  }
  return (
    <div className={s.map} ref={ref}>
      <svg aria-hidden="true">
        {paths.map(({ from, to, d }) => (
          <path
            key={from + ":" + to}
            d={d}
            className={active && linked.has(from) && linked.has(to) ? s.lit : ""}
          />
        ))}
      </svg>
      <div>
        {plan.assumptions.map((a, i) => {
          const result = results?.find((r) => r.assumptionId === a.id);
          return (
            <button key={a.id} {...bindings(a.id)} title={a.statement}>
              <CheckIcon type={a.type} />
              <span>
                {i + 1}. {checkers[a.type].label}
              </span>
              {result && <Badge status={result.status} short />}
            </button>
          );
        })}
      </div>
      <div>
        {plan.parts.map((p) => (
          <button
            key={p.id}
            {...bindings(p.id)}
            onDragOver={(e) => {
              if (connect && drag.current) e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (drag.current && drag.current !== p.id) connect?.(drag.current, p.id);
            }}
          >
            {p.name}
          </button>
        ))}
        {!plan.parts.length && <small>Add a plan part to link these checks.</small>}
      </div>
    </div>
  );
}
