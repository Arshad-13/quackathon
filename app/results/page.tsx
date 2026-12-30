import { sampleReport } from "../../src/samples/report.ts";
import { StatusLabel } from "../status-label.tsx";

/** Placeholder: Bundle F builds the results page here. */
export default function ResultsPage() {
  const { plan, results } = sampleReport;
  return (
    <>
      <h1>{plan.name}</h1>
      <ul>
        {plan.assumptions.map(({ id, statement }) => {
          const result = results.find(({ assumptionId }) => assumptionId === id);
          return <li key={id}>{result && <StatusLabel status={result.status} />} {statement}</li>;
        })}
      </ul>
    </>
  );
}
