/** Prints the router's auth header for Claude Code (see headersHelper in .mcp.json). */
import { loadKey } from "../src/key.ts";

console.log(JSON.stringify({ Authorization: `Bearer ${loadKey()}` }));
