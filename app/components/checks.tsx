import {
  Coins,
  Package,
  BookOpen,
  Building2,
  CloudRain,
  Route,
  Check,
  TriangleAlert,
  X,
  CircleHelp,
} from "lucide-react";
import type { Status, AssumptionType } from "../../src/types.ts";
import { STATUS_WORDS } from "../status-label.tsx";
export const icons = {
  exchange_rate: Coins,
  package_security: Package,
  paper_status: BookOpen,
  company_status: Building2,
  weather: CloudRain,
  road_distance: Route,
};
export const statuses: Status[] = ["holds", "at_risk", "broken", "unchecked"];
export function Badge({ status, short = false }: { status: Status; short?: boolean }) {
  const Icon = { holds: Check, at_risk: TriangleAlert, broken: X, unchecked: CircleHelp }[status];
  return (
    <span className="badge" data-status={status}>
      <Icon />
      {short ? <span className="visually-hidden">{STATUS_WORDS[status]}</span> : STATUS_WORDS[status]}
    </span>
  );
}
export function CheckIcon({ type }: { type: AssumptionType }) {
  const Icon = icons[type];
  return <Icon />;
}
