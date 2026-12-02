import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decryptSecret, encryptSecret, isEncrypted, redactSettings, timingSafeEqual } from "../src/lib/crypto-core.js";

describe("credential encryption & redaction", () => {
  const key = "super-strong-test-key-32-bytes-minimum";

  it("encrypts and decrypts secrets with AES-256-GCM and random IVs", async () => {
    const a = await encryptSecret("my-tradovate-secret", key);
    const b = await encryptSecret("my-tradovate-secret", key);
    assert.equal(isEncrypted(a), true);
    assert.notEqual(a, b, "each encryption should produce a unique IV/ciphertext");
    assert.equal(await decryptSecret(a, key), "my-tradovate-secret");
    assert.equal(await decryptSecret(b, key), "my-tradovate-secret");
  });

  it("rejects tampered ciphertext or wrong decryption keys", async () => {
    const encrypted = await encryptSecret("top-secret", key);
    await assert.rejects(() => decryptSecret(encrypted, "wrong-key"), /Failed to decrypt/);
    const tampered = `${encrypted.slice(0, -4)}AAAA`;
    await assert.rejects(() => decryptSecret(tampered, key), /Failed to decrypt/);
  });

  it("preserves backward compatibility for legacy plaintext values", async () => {
    assert.equal(isEncrypted("legacy-plain"), false);
    assert.equal(await decryptSecret("legacy-plain", key), "legacy-plain");
  });

  it("redacts sensitive fields before sending settings to the client", async () => {
    const encPassword = await encryptSecret("pw", key);
    const encSec = await encryptSecret("sec", key);
    const encWebhook = await encryptSecret("https://discord.com/api/webhooks/1/secret", key);
    const safe = redactSettings({
      id: "acc-1",
      tv_username: "trader1",
      tv_password: encPassword,
      tv_cid: "1234",
      tv_sec: encSec,
      alert_webhook_url: encWebhook,
    });
    assert.equal("tv_password" in safe, false);
    assert.equal("tv_sec" in safe, false);
    assert.equal("alert_webhook_url" in safe, false);
    assert.equal(safe.has_tv_password, true);
    assert.equal(safe.has_tv_sec, true);
    assert.equal(safe.has_alert_webhook, true);
    assert.equal(safe.credentials_encrypted, true);
    assert.equal(safe.tv_username, "trader1");
  });

  it("compares secrets in constant time", () => {
    assert.equal(timingSafeEqual("abc123", "abc123"), true);
    assert.equal(timingSafeEqual("abc123", "abc124"), false);
    assert.equal(timingSafeEqual("abc123", "abc1234"), false);
    assert.equal(timingSafeEqual("", "x"), false);
  });
});
