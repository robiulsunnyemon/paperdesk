export const usd = (n, digits = 2) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(Number(n) || 0);

export const signed = (n, digits = 2) => {
  const value = Number(n) || 0;
  const sign = value > 0 ? "+" : value < 0 ? "\u2212" : "";
  return `${sign}${usd(Math.abs(value), digits)}`;
};

export const num = (n, digits = 2) =>
  new Intl.NumberFormat("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(Number(n) || 0);

export const pct = (n, digits = 1) => `${num(n, digits)}%`;

export const clock = (value) => {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/New_York" });
};

export const dayLabel = (value) => {
  const d = value ? new Date(value) : new Date();
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", { weekday: "short", day: "numeric", month: "short", timeZone: "America/New_York" });
};

// Formats a YYYY-MM-DD key without drifting across time zones.
export const keyLabel = (key, options = { weekday: "long", month: "long", day: "numeric" }) => {
  if (!key) return "";
  const d = new Date(`${key}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return key;
  return d.toLocaleDateString("en-US", { ...options, timeZone: "UTC" });
};