import { createParseHandler, parseStatus } from "../../../src/parsing/handler";
import { configuredInference } from "../../../src/parsing/inference";

export const maxDuration = 35;
// The answer depends on the server's settings at run time, not at build time.
export const dynamic = "force-dynamic";
const infer = configuredInference(process.env);
export const GET = () => parseStatus(infer);
export const POST = createParseHandler(infer, process.env);
