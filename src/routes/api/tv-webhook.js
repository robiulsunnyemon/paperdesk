import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { sendTradeAlert } from "@/lib/alerts.server";
import { decryptSettingsCredentials, timingSafeEqual } from "@/lib/crypto.server";
import { INSTRUMENTS } from "@/lib/risk";

const AlertPayloadSchema = z.object({
  secret: z.string().max(200).optional(),
  instrument: z.string().max(40).optional(),
  ticker: z.string().max(40).optional(),
  side: z.string().max(20).optional(),
  action: z.string().max(20).optional(),
  price: z.union([z.number(), z.string()]).optional(),
  strategy: z.string().max(100).optional(),
  message: z.string().max(400).optional(),
  note: z.string().max(400).optional(),
});

function normalizeInstrument(raw) {
  const clean = String(raw || "")
    .toUpperCase()
    .replace(/^[A-Z0-9_]+:/, "") // strip exchange prefix like CME_MINI:NQ1!
    .trim();
  // Match longest instrument root first so MNQ/MES/MGC match before NQ/ES/GC
  const sorted = [...INSTRUMENTS].sort((a, b) => b.length - a.length);
  for (const root of sorted) {
    if (clean.startsWith(root)) return root;
  }
  return null;
}

function normalizeSide(raw) {
  const val = String(raw || "").trim().toLowerCase();
  if (val === "long" || val === "buy") return "long";
  if (val === "short" || val === "sell") return "short";
  return null;
}

export const Route = createFileRoute("/api/tv-webhook")({
  server: {
    handlers: {
      POST: async ({ request, context }) => {
        let rawBody;
        try {
          rawBody = await request.json();
        } catch {
          return Response.json({ ok: false, error: "Invalid JSON payload" }, { status: 400 });
        }

        const parsed = AlertPayloadSchema.safeParse(rawBody);
        if (!parsed.success) {
          return Response.json({ ok: false, error: "Malformed TradingView alert payload" }, { status: 400 });
        }
        const payload = parsed.data;

        const url = new URL(request.url);
        const token = (
          request.headers.get("x-webhook-token") ||
          url.searchParams.get("token") ||
          payload.secret ||
          ""
        ).trim();

        if (!token || token.length < 16) {
          return Response.json({ ok: false, error: "Missing or invalid webhook token" }, { status: 401 });
        }

        const serviceRole = context.getBase44().asServiceRole;
        const page = await serviceRole.entities.LabAccount.filter({ tv_webhook_token: token }, { limit: 1 });
        const accounts = page.items ?? page;
        const account = accounts[0];

        if (!account?.tv_webhook_token || !account.created_by_id || !timingSafeEqual(account.tv_webhook_token, token)) {
          return Response.json({ ok: false, error: "Unauthorized webhook token" }, { status: 401 });
        }

        const instrument = normalizeInstrument(payload.instrument || payload.ticker);
        if (!instrument) {
          return Response.json(
            { ok: false, error: `Unsupported instrument. Supported roots: ${INSTRUMENTS.join(", ")}` },
            { status: 400 },
          );
        }

        const side = normalizeSide(payload.side || payload.action);
        if (!side) {
          return Response.json({ ok: false, error: 'Missing or invalid side/action ("buy"/"sell"/"long"/"short")' }, { status: 400 });
        }

        const price = Number(payload.price);
        const safePrice = Number.isFinite(price) && price > 0 ? Number(price.toFixed(2)) : 0;
        const strategyName = (payload.strategy || "TradingView Alert").trim();
        const reason = (payload.message || `TradingView ${side.toUpperCase()} alert on ${payload.ticker || instrument}`).trim();
        const note = (payload.note || "Received via TradingView webhook — review before live execution").trim();

        const created = await serviceRole.entities.Signal.create({
          created_by_id: account.created_by_id,
          strategy_id: "tradingview_webhook",
          strategy_name: strategyName,
          instrument,
          side,
          price: safePrice,
          reason,
          status: "pending",
          note,
          source: "tradingview webhook",
        });

        const decrypted = await decryptSettingsCredentials(account).catch(() => account);
        await sendTradeAlert(decrypted, {
          title: `TradingView Alert · ${instrument} ${side.toUpperCase()}`,
          body: `${strategyName}${safePrice ? ` @ ${safePrice}` : ""}\n${reason}`,
          tone: "info",
        }).catch(() => null);

        return Response.json({
          ok: true,
          signalId: created.id,
          instrument,
          side,
          price: safePrice,
          receivedAt: new Date().toISOString(),
        });
      },
    },
  },
});
