// Real-time Telegram & Discord alert dispatcher with strict host validation (SSRF-safe).

const ALERT_TIMEOUT_MS = 6000;

function parseTelegramTarget(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return null;
  // Format 1: "BOT_TOKEN|CHAT_ID"
  if (trimmed.includes("|")) {
    const [token, chatId] = trimmed.split("|").map((s) => s.trim());
    if (!token || !chatId) return null;
    return { url: `https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, chatId };
  }
  // Format 2: Full Telegram sendMessage URL with chat_id query param
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" || parsed.hostname !== "api.telegram.org") return null;
    const chatId = parsed.searchParams.get("chat_id");
    if (!chatId) return null;
    parsed.search = "";
    return { url: parsed.toString(), chatId };
  } catch {
    return null;
  }
}

function validateDiscordWebhook(raw) {
  try {
    const parsed = new URL(String(raw || "").trim());
    if (parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    if (host !== "discord.com" && host !== "discordapp.com" && host !== "ptb.discord.com" && host !== "canary.discord.com") {
      return null;
    }
    if (!parsed.pathname.startsWith("/api/webhooks/")) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export async function sendTradeAlert(settings, { title, body, tone = "info" }) {
  const channel = settings?.alert_channel || "none";
  const target = settings?.alert_webhook_url || "";
  if (channel === "none" || !target) return { ok: false, skipped: true, reason: "Alerts not configured" };

  const prefix = tone === "danger" ? "🚨" : tone === "profit" ? "✅" : tone === "warning" ? "⚠️" : "📡";
  const message = `${prefix} **PaperDesk Lab — ${title}**\n${body}`;

  if (channel === "discord") {
    const url = validateDiscordWebhook(target);
    if (!url) return { ok: false, error: "Invalid Discord webhook URL (must be https://discord.com/api/webhooks/...)" };
    const color = tone === "danger" ? 0xd9534f : tone === "profit" ? 0x48a870 : tone === "warning" ? 0xeab308 : 0x38bdf8;
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        username: "PaperDesk Lab",
        embeds: [
          {
            title: `${prefix} ${title}`,
            description: body,
            color,
            timestamp: new Date().toISOString(),
          },
        ],
      }),
      signal: AbortSignal.timeout(ALERT_TIMEOUT_MS),
    });
    if (!res.ok) return { ok: false, error: `Discord returned HTTP ${res.status}` };
    return { ok: true, channel: "discord" };
  }

  if (channel === "telegram") {
    const tg = parseTelegramTarget(target);
    if (!tg) {
      return {
        ok: false,
        error: "Invalid Telegram format. Use BOT_TOKEN|CHAT_ID (or https://api.telegram.org/bot.../sendMessage?chat_id=...)",
      };
    }
    const res = await fetch(tg.url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chat_id: tg.chatId,
        text: message.replaceAll("**", ""),
      }),
      signal: AbortSignal.timeout(ALERT_TIMEOUT_MS),
    });
    if (!res.ok) return { ok: false, error: `Telegram returned HTTP ${res.status}` };
    return { ok: true, channel: "telegram" };
  }

  return { ok: false, error: `Unsupported alert channel: ${channel}` };
}
