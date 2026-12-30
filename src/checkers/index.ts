import type { AssumptionType, Checker } from "../types.ts";
import { companyStatus } from "./company-status.ts";
import { exchangeRate } from "./exchange-rate.ts";
import { packageSecurity } from "./package-security.ts";
import { paperStatus } from "./paper-status.ts";
import { roadDistance } from "./road-distance.ts";
import { weather } from "./weather.ts";

export const checkers: Record<AssumptionType, Checker> = {
  exchange_rate: exchangeRate,
  package_security: packageSecurity,
  paper_status: paperStatus,
  company_status: companyStatus,
  weather: weather,
  road_distance: roadDistance,
};
