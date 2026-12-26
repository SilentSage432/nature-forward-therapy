/**
 * Display labels for request-time Overview values.
 * These map existing status tokens to honest wording. They do not
 * change how the underlying checks are calculated.
 */

export function databaseCheckLabel(
  status: "Operational" | "Degraded" | "Unavailable",
): string {
  if (status === "Operational") return "Check succeeded";
  if (status === "Degraded") return "Check slow";
  return "Check failed";
}

export function authSecretLabel(status: "Active" | "Misconfigured"): string {
  return status === "Active" ? "Configured" : "Missing";
}

export function endpointCheckLabel(
  availability: "reachable" | "unreachable" | "not-configured" | undefined,
  ok: boolean,
): string {
  if (availability === "not-configured") return "Not configured";
  return ok ? "Endpoint responded" : "Check failed";
}
