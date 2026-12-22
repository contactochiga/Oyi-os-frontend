/** Only the configured public profile-avatar bucket may render a chat contact photo. */
export function trustedMaintenanceAvatar(raw: string | null | undefined, configuredOrigin: string | undefined): string | null {
  try {
    const image = new URL(raw || ""), origin = new URL(configuredOrigin || "");
    return image.protocol === "https:" && origin.protocol === "https:" && image.origin === origin.origin && !image.username && !image.password && !image.search && !image.hash && image.pathname.startsWith("/storage/v1/object/public/profile-avatars/") ? image.href : null;
  } catch { return null; }
}
