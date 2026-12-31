import { createParseHandler } from "../../../src/parsing/handler";
import { configuredInference } from "../../../src/parsing/inference";

export const maxDuration = 35;
export const POST = createParseHandler(configuredInference(process.env), process.env);
