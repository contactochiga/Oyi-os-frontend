type IrRemoteButton = {
  canonical: string;
  label: string;
  providerKey: string;
  keyId?: string | number | null;
  keyName?: string | null;
};

function normalizeIrKey(value: unknown) {
  return String(value || "").trim().toLowerCase().replace(/[\s.-]+/g, "_");
}

function canonicalTvKey(definition: any) {
  const normalized = [
    definition?.key_name,
    definition?.key,
    definition?.key_code,
    definition?.code,
    definition?.value,
  ].map(normalizeIrKey).filter(Boolean);
  if (normalized.some((key) => key === "power" || key === "power_toggle")) return "power";
  if (normalized.some((key) => key === "ok" || key === "enter" || key === "select")) return "ok";
  if (normalized.some((key) => key === "navigate_up" || key === "nav_up" || key === "up")) return "up";
  if (normalized.some((key) => key === "navigate_down" || key === "nav_down" || key === "down")) return "down";
  if (normalized.some((key) => key === "navigate_left" || key === "nav_left" || key === "left")) return "left";
  if (normalized.some((key) => key === "navigate_right" || key === "nav_right" || key === "right")) return "right";
  if (normalized.some((key) => key === "volume_up" || key === "vol_up" || key === "volume+")) return "volume_up";
  if (normalized.some((key) => key === "volume_down" || key === "vol_down" || key === "volume_")) return "volume_down";
  if (normalized.some((key) => key === "channel_up" || key === "ch_up" || key === "channel+")) return "channel_up";
  if (normalized.some((key) => key === "channel_down" || key === "ch_down" || key === "channel_")) return "channel_down";
  if (normalized.some((key) => key === "mute")) return "mute";
  if (normalized.some((key) => key === "input" || key === "source")) return "source";
  if (normalized.some((key) => key === "back" || key === "return")) return "back";
  if (normalized.some((key) => key === "homepage" || key === "home")) return "home";
  if (normalized.some((key) => key === "menu")) return "menu";
  return normalized[0] || "";
}

export function tvRemoteButtonMap(device: {metadata?: Record<string, any> | null}) {
  const supportedKeys = Array.isArray(device?.metadata?.ir_appliance?.supported_keys)
    ? device.metadata.ir_appliance.supported_keys
    : [];
  const map = new Map<string, IrRemoteButton>();
  for (const definition of supportedKeys) {
    const canonical = canonicalTvKey(definition);
    const providerKey = String(definition?.key || definition?.key_code || definition?.code || definition?.value || "").trim();
    if (!canonical || !providerKey || map.has(canonical)) continue;
    map.set(canonical, {
      canonical,
      label: String(definition?.key_name || definition?.key || canonical).trim(),
      providerKey,
      keyId: definition?.key_id ?? definition?.id ?? null,
      keyName: definition?.key_name || null,
    });
  }
  return map;
}

