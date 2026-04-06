/** Short label for header (host only, no secrets) */
export function supabaseHostLabel(url: string | undefined): string {
  if (!url) return "not configured";
  try {
    return new URL(url).host;
  } catch {
    return "invalid URL";
  }
}
