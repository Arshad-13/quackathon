import { discordUrl, discordWebhook, type DiscordPayload } from "./discord.ts";

export function slackUrl(raw: string | undefined): URL | undefined {
  try {
    if (!raw || raw.length > 512) return;
    const url = new URL(raw.trim());
    // Only incoming webhooks: workflow and trigger addresses expect a different body.
    if (url.origin !== "https://hooks.slack.com" || url.username || url.password || url.search || url.hash ||
        !/^\/services\/T[A-Z0-9]+\/B[A-Z0-9]+\/[A-Za-z0-9]+$/.test(url.pathname)) return;
    return url;
  } catch {}
}

/** A personal destination: a Discord or a Slack incoming webhook. */
export const webhookUrl = (raw: string | undefined) => discordUrl(raw) ?? slackUrl(raw);

const cut = (value: string, max: number) =>
  value.length > max ? (value.slice(0, max - 1) + "…").toWellFormed() : value;
const escaped = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
// Plain text, so that names and statements can't mention anyone or add formatting.
const plain = (value: string, max: number) => ({ type: "plain_text", text: cut(value, max), emoji: false });
const section = (value: string) => ({ type: "section", text: plain(value, 3000) });

/** The same message as for Discord, laid out for Slack. */
export function slackPayload({ embeds: [embed] }: DiscordPayload) {
  const url = "url" in embed ? embed.url : undefined;
  return {
    text: escaped(`${embed.title}\n${embed.description.split("\n")[0]}`),
    unfurl_links: false,
    unfurl_media: false,
    blocks: [
      { type: "header", text: plain(embed.title, 150) },
      section(embed.description),
      // Slack allows 50 blocks: the header, the description, these and the link.
      ...embed.fields.slice(0, 47).map(({ name, value }) => section(`${name}\n${value}`)),
      ...(url ? [{ type: "section", text: { type: "mrkdwn", text: `<${url}|Open the plan in FactLock>` } }] : []),
    ],
  };
}

/** Sends to whichever service the address belongs to. */
export function webhookSender(raw: string | undefined, send = fetch) {
  const url = slackUrl(raw);
  if (!url) return discordWebhook(raw, send);
  const token = url.pathname.split("/").at(-1)!;
  return async (payload: DiscordPayload): Promise<boolean> => {
    try {
      const body = JSON.stringify(slackPayload(payload));
      if (body.includes(token)) return false;
      const response = await send(url, {
        method: "POST", headers: { "Content-Type": "application/json" }, body,
        signal: AbortSignal.timeout(5000), redirect: "error",
      });
      await response.body?.cancel();
      return response.ok;
    } catch {
      return false;
    }
  };
}
