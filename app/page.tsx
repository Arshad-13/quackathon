import { checkers } from "../src/checkers/index.ts";
import { samplePlan } from "../src/samples/plan.ts";

/** Placeholder: Bundle E builds the plan builder here. */
export default function PlanPage() {
  return (
    <>
      <h1>Tell it what your plan depends on, and it tells you when to rethink.</h1>
      <h2>{samplePlan.name}</h2>
      <ul>
        {samplePlan.assumptions.map(({ id, type, statement }) => (
          <li key={id}>{checkers[type].label}: {statement}</li>
        ))}
      </ul>
    </>
  );
}
