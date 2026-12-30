"use client";
import { useState } from "react";
import { checkers } from "../../../src/checkers/index.ts";
import type { Assumption, AssumptionType } from "../../../src/types.ts";
import { ASSUMPTION_TYPES } from "../../../src/types.ts";
import { CheckIcon } from "../checks";
import s from "./builder.module.css";

export function Picker({ choose }: { choose: (type: AssumptionType) => void }) {
  const [query, setQuery] = useState("");
  const found = ASSUMPTION_TYPES.filter((type) =>
    [checkers[type].label, type, ...checkers[type].fields.map((f) => f.example)]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <h2>Choose a check</h2>
      <input
        className={s.search}
        placeholder="Search checks"
        aria-label="Search checks"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className={query ? s.list : s.wheel}>
        {found.map((type) => (
          <button type="button" key={type} onClick={() => choose(type)}>
            <CheckIcon type={type} />
            {checkers[type].label}
          </button>
        ))}
        {!found.length && <p>No checks found.</p>}
      </div>
    </>
  );
}
function describe(type: AssumptionType, i: Record<string, string>, op: string, n: string) {
  const limit = (op === "<=" ? "at most " : "at least ") + n;
  switch (type) {
    case "exchange_rate":
      return `1 ${i.base} costs ${limit} ${i.quote}`;
    case "road_distance":
      return `The drive from ${i.from} to ${i.to} is ${limit} km`;
    case "package_security":
      return `${i.name} ${i.version} on ${i.ecosystem} has no known vulnerabilities`;
    case "company_status":
      return `${i.name} is an active registered company`;
    case "paper_status":
      return `The study ${i.doi} has not been retracted`;
    case "weather":
      return `${i.place} gets ${limit} mm of rain over ${i.days} days`;
  }
}
export function AssumptionEditor({
  type,
  old,
  save,
}: {
  type: AssumptionType;
  old?: Assumption;
  save: (a: Assumption) => void;
}) {
  const checker = checkers[type],
    limit = checker.limit;
  const [input, setInput] = useState(
    old?.input ?? Object.fromEntries(checker.fields.map((f) => [f.name, f.example])),
  );
  const [op, setOp] = useState(old?.limit.op ?? "<=");
  const [value, setValue] = useState(
    String(old?.limit.value ?? (limit.kind === "number" ? limit.example : "")),
  );
  const [statement, setStatement] = useState<string | undefined>(old?.statement);
  const [error, setError] = useState("");
  const generated = describe(type, input, op, value);
  function field(name: string) {
    const f = checker.fields.find((f) => f.name === name)!;
    const props = {
      value: input[name],
      "aria-label": f.label,
      title: f.label,
      required: true,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        setStatement(undefined);
        setInput({ ...input, [name]: e.target.value });
      },
    };
    return f.options ? (
      <select {...props}>
        {f.options.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    ) : (
      <input
        {...props}
        maxLength={200}
        placeholder={f.example}
        size={Math.max(4, Math.min(input[name].length, 30))}
      />
    );
  }
  const numeric = (
    <>
      <select
        aria-label="Comparison"
        value={op}
        onChange={(e) => {
          setStatement(undefined);
          setOp(e.target.value as "<=" | ">=");
        }}
      >
        <option value="<=">at most</option>
        <option value=">=">at least</option>
      </select>{" "}
      <input
        aria-label={limit.label}
        type="number"
        required
        step="any"
        value={value}
        onChange={(e) => {
          setStatement(undefined);
          setValue(e.target.value);
        }}
      />
    </>
  );
  function sentence() {
    switch (type) {
      case "exchange_rate":
        return (
          <>
            1 {field("base")} costs {numeric} {field("quote")}
          </>
        );
      case "road_distance":
        return (
          <>
            The drive from {field("from")} to {field("to")} is {numeric} km.
          </>
        );
      case "weather":
        return (
          <>
            {field("place")} gets {numeric} mm of rain over {field("days")} days.
          </>
        );
      case "package_security":
        return (
          <>
            {field("name")} version {field("version")} on {field("ecosystem")} has no known vulnerabilities.
          </>
        );
      case "company_status":
        return <>{field("name")} is an active registered company.</>;
      case "paper_status":
        return <>Study with DOI {field("doi")} has not been retracted.</>;
    }
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const cleaned = Object.fromEntries(Object.entries(input).map(([k, v]) => [k, v.trim()]));
        const problem = checker.validate(cleaned);
        if (problem) return setError(problem);
        const text = (statement ?? generated).trim();
        if (!text || text.length > 200) return setError("Use 1 to 200 characters for the statement.");
        save({
          id: old?.id ?? crypto.randomUUID(),
          input: cleaned,
          type,
          statement: text,
          limit: limit.kind === "fixed" ? limit.limit : { op, value: Number(value) },
        });
      }}
    >
      <h2>{checker.label}</h2>
      <div className={s.sentence}>{sentence()}</div>
      <label>
        Statement in your report
        <input
          className={s.search}
          value={statement ?? generated}
          maxLength={200}
          onChange={(e) => setStatement(e.target.value)}
        />
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button className="cta">{old ? "Save changes" : "Add assumption"}</button>
    </form>
  );
}
