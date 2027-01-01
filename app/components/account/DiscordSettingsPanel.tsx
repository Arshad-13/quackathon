"use client";

import { useEffect, useRef, useState } from "react";
import type { DiscordSettings } from "../../../src/accounts/types.ts";
import { changeDiscord, getDiscord, problemText, removeDiscord, testDiscord } from "./api.ts";
import s from "./account.module.css";

export function DiscordSettingsPanel({ id, watched }: { id: string; watched: boolean }) {
  const [settings, setSettings] = useState<DiscordSettings>();
  const [webhook, setWebhook] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; error?: boolean }>();
  const mounted = useRef(true);
  const changed = !!webhook.trim() || enabled !== settings?.enabled;

  function update(next: DiscordSettings) {
    setSettings(next);
    setEnabled(next.enabled);
    setWebhook("");
  }

  useEffect(() => {
    let current = true;
    mounted.current = true;
    // A failed load leaves the panel hidden.
    getDiscord(id).then((next) => { if (current) update(next); }, () => {});
    return () => {
      current = false;
      mounted.current = false;
    };
  }, [id]);

  /** The action resolves to what to show, which is dropped if the panel has gone. */
  async function perform(action: () => Promise<() => void>) {
    if (busy) return;
    setBusy(true);
    setFeedback(undefined);
    try {
      const show = await action();
      if (mounted.current) show();
    } catch (error) {
      if (mounted.current) setFeedback({ message: problemText(error), error: true });
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  if (!settings || (!settings.available && !settings.configured)) return null;

  const service = settings.service === "slack" ? "Slack" : "Discord";
  const status = settings.configured
    ? !settings.ready ? "Saved webhook unavailable. Replace it to resume delivery."
      : !settings.enabled ? `${service} webhook saved · alerts paused`
      : watched ? `${service} webhook saved · daily alerts enabled`
      : `${service} webhook saved · turn on daily checks to receive alerts`
    : "No webhook saved yet";

  return (
    <details className={s.discordSettings}>
      <summary>Discord or Slack alerts</summary>
      <p>{status}</p>
      {settings.available && (
        <form onSubmit={(event) => {
          event.preventDefault();
          void perform(async () => {
            const next = await changeDiscord(id, enabled, webhook.trim() || undefined);
            return () => {
              update(next);
              setFeedback({ message: "Alert settings saved." });
            };
          });
        }}>
          <p>Discord: open the channel&apos;s settings, then Integrations, then Webhooks, and copy a webhook&apos;s URL.</p>
          <p>Slack: create an app with Incoming Webhooks turned on, add it to a channel, and copy its webhook URL.</p>
          <p>Each plan sends to one channel. Anyone with this URL can post there, so keep it private.</p>
          <fieldset disabled={busy}>
            <label>
              Discord or Slack webhook URL
              <input type="password" autoComplete="new-password" spellCheck={false} maxLength={512}
                className={s.discordInput} value={webhook} onChange={(event) => setWebhook(event.target.value)}
                placeholder={settings.configured ? "Enter a new URL to replace the saved webhook" : "Paste webhook URL"} />
            </label>
            <label className={s.watch}>
              <input type="checkbox" role="switch" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
              <span>Send alerts when a daily check finds changes</span>
            </label>
            <div className="actions">
              <button className="secondary" disabled={!changed}>Save alert settings</button>
              <button type="button" disabled={!settings.ready || !!webhook.trim()} onClick={() => void perform(async () => {
                await testDiscord(id);
                return () => setFeedback({ message: `${service} accepted the test message.` });
              })}>Send test message</button>
            </div>
          </fieldset>
        </form>
      )}
      {settings.configured && <button type="button" disabled={busy} onClick={() => void perform(async () => {
        const next = await removeDiscord(id);
        return () => {
          update(next);
          setFeedback({ message: "Webhook removed and alerts disabled." });
        };
      })}>Remove webhook</button>}
      {busy && <p role="status">Working on alert settings…</p>}
      {feedback && <p role={feedback.error ? "alert" : "status"} className={feedback.error ? "error" : undefined}>
        {feedback.message}
      </p>}
    </details>
  );
}
