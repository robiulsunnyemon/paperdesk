import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  authenticate,
  buildBracketPayload,
  clearTokenCache,
  findExitFill,
  findFillForOrder,
} from "../src/lib/tradovate.server.js";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  clearTokenCache();
});

describe("Tradovate broker client", () => {
  it("builds atomic OSO + OCO bracket order payloads", () => {
    const payload = buildBracketPayload({
      accountSpec: "DEMO12345",
      accountId: "998877",
      symbol: "MESZ6",
      action: "Buy",
      exitAction: "Sell",
      qty: 2,
      stopPrice: 5985.25,
      targetPrice: 6025.5,
    });

    assert.deepEqual(payload, {
      accountSpec: "DEMO12345",
      accountId: 998877,
      action: "Buy",
      symbol: "MESZ6",
      orderType: "Market",
      orderQty: 2,
      timeInForce: "Day",
      isAutomated: true,
      bracket1: { action: "Sell", orderType: "Limit", price: 6025.5 },
      bracket2: { action: "Sell", orderType: "Stop", stopPrice: 5985.25 },
    });
  });

  it("computes VWAP fill price across partial fills and matches stop/target exits", () => {
    const fills = [
      { orderId: 1001, contractId: 50, action: "Buy", qty: 1, price: 6000.0, timestamp: "2026-12-01T14:00:00Z" },
      { orderId: 1001, contractId: 50, action: "Buy", qty: 3, price: 6002.0, timestamp: "2026-12-01T14:00:01Z" },
      { orderId: 1002, contractId: 50, action: "Sell", qty: 4, price: 6012.5, timestamp: "2026-12-01T14:15:00Z" },
    ];

    const entry = findFillForOrder(fills, "1001");
    assert.equal(entry.qty, 4);
    assert.equal(entry.price, 6001.5);

    const exit = findExitFill(fills, {
      side: "long",
      broker_contract_id: "50",
      stop_order_id: "1003",
      target_order_id: "1002",
      opened_at: "2026-12-01T14:00:00Z",
    });
    assert.equal(exit.price, 6012.5);
    assert.equal(exit.source, "broker target fill");
  });

  it("caches authentication tokens until expiry and honors forceRefresh", async () => {
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      return new Response(
        JSON.stringify({
          accessToken: `tok-${calls}`,
          expirationTime: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };

    const creds = { tv_username: "u1", tv_password: "p1", tv_cid: "c1", tv_sec: "s1" };
    const first = await authenticate("demo", creds);
    const second = await authenticate("demo", creds);
    const forced = await authenticate("demo", creds, { forceRefresh: true });

    assert.equal(first, "tok-1");
    assert.equal(second, "tok-1");
    assert.equal(forced, "tok-2");
    assert.equal(calls, 2);
  });
});
