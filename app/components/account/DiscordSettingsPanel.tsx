"use client";

import { useState } from "react";
import type { DiscordSettings } from "../../../src/accounts/types.ts";
import { changeDiscord, getDiscord, problemText, removeDiscord, testDiscord } from "./api.ts";
import s from "./account.module.css";

export function DiscordSettingsPanel({ id, watched }: { id: string; watched: boolean }) {
  const [settings, setSettings] = useState<DiscordSettings>();
  const [webhook, setWebhook] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; error?: boolean }>();
  const changed = !!webhook.trim() || enabled !== settings?.enabled;

  function update(next: DiscordSettings) {
    setSettings(next);
    setEnabled(next.enabled);
    setWebhook("");
  }

  async function perform(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setFeedback(undefined);
    try {
      await action();
    } catch (error) {
      setFeedback({ message: problemText(error), error: true });
    } finally {
      setBusy(false);
    }
  }

  function load() {
    return perform(async () => update(await getDiscord(id)));
  }

  const status = settings?.configured
    ? !settings.ready ? "Saved webhook unavailable. Replace it to resume delivery."
      : !settings.enabled ? "Webhook saved · alerts paused"
      : watched ? "Webhook saved · daily alerts enabled" : "Webhook saved · turn on daily checks to receive alerts"
    : settings?.available ? "No personal webhook configured" : "Personal Discord alerts are unavailable on this site";

  return (
    <details className={s.discordSettings} onToggle={(event) => {
      if (event.currentTarget.open && !settings && !feedback) void load();
    }}>
      <summary>Discord alerts</summary>
      {!settings && !busy && <button type="button" onClick={() => void load()}>Load settings</button>}
      {settings && <p>{status}</p>}
      {settings?.available && (
        <form onSubmit={(event) => {
          event.preventDefault();
          void perform(async () => {
            update(await changeDiscord(id, enabled, webhook.trim() || undefined));
            setFeedback({ message: "Discord settings saved." });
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
                setFeedback({ message: "Discord accepted the test notification." });
              })}>Send Test Notification</button>
            </div>
          </fieldset>
        </form>
      )}
      {settings?.configured && <button type="button" disabled={busy} onClick={() => void perform(async () => {
        update(await removeDiscord(id));
        setFeedback({ message: "Webhook removed and alerts disabled." });
      })}>Remove webhook</button>}
      {busy && <p role="status">Working on Discord settings…</p>}
      {feedback && <p role={feedback.error ? "alert" : "status"} className={feedback.error ? "error" : undefined}>
        {feedback.message}
      </p>}
    </details>
  );
}
