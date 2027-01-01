import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { slackUrl, webhookUrl } from "./slack.ts";
import type { StoredDiscord } from "./store.ts";
import type { DiscordSettings } from "./types.ts";

function scope(userId: string, planId: string) {
  return Buffer.from(JSON.stringify(["factlock-discord-v1", userId, planId.toLowerCase()]));
}

export function discordCredentials(rawKey: string | undefined) {
  if (!rawKey || !/^[a-f0-9]{64}$/i.test(rawKey)) return;
  const key = Buffer.from(rawKey, "hex");

  return {
    seal(url: URL, userId: string, planId: string) {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      cipher.setAAD(scope(userId, planId));
      const body = Buffer.concat([cipher.update(url.href, "utf8"), cipher.final()]);
      return "v1." + Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
    },
    open(stored: string | null, userId: string, planId: string) {
      if (!stored?.startsWith("v1.") || stored.length > 768) return;
      try {
        const value = Buffer.from(stored.slice(3), "base64url");
        const decipher = createDecipheriv("aes-256-gcm", key, value.subarray(0, 12));
        decipher.setAAD(scope(userId, planId));
        decipher.setAuthTag(value.subarray(12, 28));
        const plain = Buffer.concat([decipher.update(value.subarray(28)), decipher.final()]).toString("utf8");
        return webhookUrl(plain)?.href;
      } catch {}
    },
  };
}

export function describeDiscord(
  stored: StoredDiscord, credentials: ReturnType<typeof discordCredentials>, userId: string, id: string,
): DiscordSettings {
  const url = credentials?.open(stored.webhook, userId, id);
  return {
    available: !!credentials,
    configured: stored.webhook !== null,
    enabled: stored.enabled === true,
    ready: !!url,
    service: url ? slackUrl(url) ? "slack" : "discord" : null,
  };
}
