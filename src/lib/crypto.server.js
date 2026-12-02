import { secrets } from "base44:runtime";
import { decryptSecret, encryptSecret, redactSettings, timingSafeEqual } from "@/lib/crypto-core";

export { redactSettings, timingSafeEqual };

export function getEncryptionKey() {
  try {
    return secrets.get("CREDENTIAL_ENCRYPTION_KEY") || "";
  } catch {
    return "";
  }
}

export function getCronSecret() {
  try {
    return secrets.get("CRON_SECRET") || "";
  } catch {
    return "";
  }
}

export function getProviderSecret(provider) {
  try {
    if (provider === "massive") return secrets.get("MASSIVE_API_KEY") || secrets.get("POLYGON_API_KEY") || "";
    if (provider === "databento") return secrets.get("DATABENTO_API_KEY") || "";
    return "";
  } catch {
    return "";
  }
}

export function getMarketProviderStatus() {
  return {
    massiveConfigured: Boolean(getProviderSecret("massive")),
    databentoConfigured: Boolean(getProviderSecret("databento")),
  };
}

export async function encryptCredentialsPatch(patch) {
  const key = getEncryptionKey();
  const next = { ...patch };

  if ("tv_password" in next) {
    if (!next.tv_password) delete next.tv_password;
    else next.tv_password = await encryptSecret(next.tv_password, key);
  }

  if ("tv_sec" in next) {
    if (!next.tv_sec) delete next.tv_sec;
    else next.tv_sec = await encryptSecret(next.tv_sec, key);
  }

  if ("alert_webhook_url" in next) {
    if (!next.alert_webhook_url) delete next.alert_webhook_url;
    else next.alert_webhook_url = await encryptSecret(next.alert_webhook_url, key);
  }

  return next;
}

export async function decryptSettingsCredentials(settings) {
  if (!settings) return settings;
  const key = getEncryptionKey();
  return {
    ...settings,
    tv_password: await decryptSecret(settings.tv_password || "", key),
    tv_sec: await decryptSecret(settings.tv_sec || "", key),
    alert_webhook_url: await decryptSecret(settings.alert_webhook_url || "", key),
  };
}
