import { createFileRoute } from "@tanstack/react-router";
import { executeCycleForAccount } from "@/lib/bot-engine.server";
import { getCronSecret, timingSafeEqual } from "@/lib/crypto.server";

// Wrap service-role entity calls so every query/write stays strictly scoped to one account owner.
function scopedBase44(serviceRole, ownerId) {
  const scopeEntity = (entity) => ({
    list: async (sort, limit) => {
      const page = await entity.filter(
        { created_by_id: ownerId },
        { ...(sort ? { sort } : {}), ...(limit ? { limit } : {}) },
      );
      return page.items ?? page;
    },
    filter: async (query = {}, sortOrOpts, limit) => {
      const scopedQuery = { ...query, created_by_id: ownerId };
      if (typeof sortOrOpts === "object" && sortOrOpts !== null) {
        const page = await entity.filter(scopedQuery, sortOrOpts);
        return page.items ?? page;
      }
      const page = await entity.filter(
        scopedQuery,
        { ...(sortOrOpts ? { sort: sortOrOpts } : {}), ...(limit ? { limit } : {}) },
      );
      return page.items ?? page;
    },
    create: (payload) => entity.create({ ...payload, created_by_id: ownerId }),
    update: (id, payload) => entity.update(id, payload),
    get: async (id) => {
      const item = await entity.get(id);
      if (!item || String(item.created_by_id) !== String(ownerId)) return null;
      return item;
    },
  });

  return {
    entities: {
      LabAccount: scopeEntity(serviceRole.entities.LabAccount),
      Strategy: scopeEntity(serviceRole.entities.Strategy),
      Trade: scopeEntity(serviceRole.entities.Trade),
      Signal: scopeEntity(serviceRole.entities.Signal),
    },
  };
}

function readBearerOrHeader(request) {
  const headerSecret = request.headers.get("x-cron-secret");
  if (headerSecret) return headerSecret.trim();
  const auth = request.headers.get("authorization") || "";
  if (auth.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  return "";
}

export const Route = createFileRoute("/api/bot-tick")({
  server: {
    handlers: {
      POST: async ({ request, context }) => {
        const expected = getCronSecret();
        if (!expected) {
          return Response.json(
            { ok: false, error: "CRON_SECRET is not configured on the server" },
            { status: 503 },
          );
        }

        const provided = readBearerOrHeader(request);
        if (!provided || !timingSafeEqual(provided, expected)) {
          return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
        }

        const serviceRole = context.getBase44().asServiceRole;
        const page = await serviceRole.entities.LabAccount.filter({ bot_status: "running" }, { limit: 100 });
        const accounts = page.items ?? page;

        const summary = [];
        for (const account of accounts) {
          if (!account.created_by_id) continue;
          try {
            const tenantClient = scopedBase44(serviceRole, account.created_by_id);
            const outcome = await executeCycleForAccount(tenantClient, account, { requireRunning: true });
            summary.push({
              accountId: account.id,
              environment: account.environment,
              skipped: Boolean(outcome.skipped),
              reason: outcome.reason ?? null,
              scanned: outcome.results?.length ?? 0,
              placed: (outcome.results ?? []).filter((r) => r.action === "order placed").length,
              blocked: (outcome.results ?? []).filter((r) => r.action === "blocked" || r.action === "rejected").length,
              brokerError: outcome.brokerError ?? null,
            });
          } catch (error) {
            summary.push({
              accountId: account.id,
              environment: account.environment,
              error: error?.message ?? "Cycle failed",
            });
          }
        }

        return Response.json({
          ok: true,
          processedAccounts: summary.length,
          ranAt: new Date().toISOString(),
          summary,
        });
      },
    },
  },
});
