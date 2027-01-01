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

  const status = settings.configured
    ? !settings.ready ? "Saved webhook unavailable. Replace it to resume delivery."
      : !settings.enabled ? "Webhook saved · alerts paused"
      : watched ? "Webhook saved · daily alerts enabled" : "Webhook saved · turn on daily checks to receive alerts"
    : "No personal webhook configured";

  return (
    <details className={s.discordSettings}>
      <summary>Discord alerts</summary>
      <p>{status}</p>
      {settings.available && (
        <form onSubmit={(event) => {
          event.preventDefault();
          void perform(async () => {
            const next = await changeDiscord(id, enabled, webhook.trim() || undefined);
            return () => {
              update(next);
              setFeedback({ message: "Discord settings saved." });
            };
          });
        }}>
          <p>In Discord, open the channel&apos;s Integrations settings, create an incoming webhook, and paste its URL here.</p>
          <fieldset disabled={busy}>
            <label>
              Discord webhook URL
              <input type="password" autoComplete="new-password" spellCheck={false} maxLength={512}
                className={s.discordInput} value={webhook} onChange={(event) => setWebhook(event.target.value)}
                placeholder={settings.configured ? "Enter a new URL to replace the saved webhook" : "Paste webhook URL"} />
            </label>
            <label className={s.watch}>
              <input type="checkbox" role="switch" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
              <span>Send alerts when a daily check finds changes</span>
            </label>
            <div className="actions">
              <button className="secondary" disabled={!changed}>Save Discord settings</button>
              <button type="button" disabled={!settings.ready || !!webhook.trim()} onClick={() => void perform(async () => {
                await testDiscord(id);
                return () => setFeedback({ message: "Discord accepted the test notification." });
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
      {busy && <p role="status">Working on Discord settings…</p>}
      {feedback && <p role={feedback.error ? "alert" : "status"} className={feedback.error ? "error" : undefined}>
        {feedback.message}
      </p>}
    </details>
  );
}
