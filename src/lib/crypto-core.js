const PREFIX = "enc:v1:";
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64Url(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(input) {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((input.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

async function deriveKey(keyMaterial, usages) {
  const raw = encoder.encode(String(keyMaterial));
  const hash = await globalThis.crypto.subtle.digest("SHA-256", raw);
  return globalThis.crypto.subtle.importKey("raw", hash, { name: "AES-GCM" }, false, usages);
}

export function isEncrypted(value) {
  return typeof value === "string" && value.startsWith(PREFIX);
}

export async function encryptSecret(plaintext, keyMaterial) {
  if (!plaintext) return "";
  if (!keyMaterial) return plaintext;
  if (isEncrypted(plaintext)) return plaintext;

  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(keyMaterial, ["encrypt"]);
  const ciphertext = await globalThis.crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    encoder.encode(String(plaintext)),
  );
  return `${PREFIX}${toBase64Url(iv)}.${toBase64Url(new Uint8Array(ciphertext))}`;
}

export async function decryptSecret(value, keyMaterial) {
  if (!value) return "";
  if (!isEncrypted(value)) return value;
  if (!keyMaterial) {
    throw new Error("CREDENTIAL_ENCRYPTION_KEY secret is required to decrypt stored broker credentials");
  }

  const payload = value.slice(PREFIX.length);
  const parts = payload.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error("Stored broker credential payload is malformed");
  }

  const iv = fromBase64Url(parts[0]);
  const ciphertext = fromBase64Url(parts[1]);
  const key = await deriveKey(keyMaterial, ["decrypt"]);
  try {
    const plainBuffer = await globalThis.crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
    return decoder.decode(plainBuffer);
  } catch {
    throw new Error("Failed to decrypt stored broker credentials — check CREDENTIAL_ENCRYPTION_KEY");
  }
}

export function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  const maxLen = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}

export function redactSettings(settings) {
  if (!settings) return settings;
  const { tv_password, tv_sec, alert_webhook_url, ...safe } = settings;
  return {
    ...safe,
    has_tv_password: Boolean(tv_password),
    has_tv_sec: Boolean(tv_sec),
    has_alert_webhook: Boolean(alert_webhook_url),
    credentials_encrypted:
      (!tv_password || isEncrypted(tv_password)) &&
      (!tv_sec || isEncrypted(tv_sec)) &&
      (!alert_webhook_url || isEncrypted(alert_webhook_url)) &&
      (Boolean(tv_password) || Boolean(tv_sec) || Boolean(alert_webhook_url)),
  };
}
