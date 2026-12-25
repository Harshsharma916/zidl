import { ALL_FEATURES, type Feature } from "@common/features";

/**
 * What the server made of the key: accepted, rejected (a wrong key), or not
 * reached (the server's fault, not the key's). Absent means no key was checked.
 */
export type KeyStatus = "checking" | "valid" | "invalid" | "unreachable";

export interface Entitlements {
  plan: string;
  features: Feature[];
  keyStatus?: KeyStatus;
}

export function defaultEntitlements(): Entitlements {
  return { plan: "local", features: ALL_FEATURES };
}

// Best-effort — never rejects. The SDK must not break the host, and a flaky
// server should degrade to the default plan rather than throw.
export async function fetchEntitlements(
  apiBase?: string,
  zidlKey?: string,
): Promise<Entitlements> {
  if (!apiBase || !zidlKey) return defaultEntitlements();
  try {
    const res = await fetch(`${apiBase}/api/entitlements`, {
      headers: { "x-zidl-activation": zidlKey },
    });
    if (res.status === 401 || res.status === 403) {
      return { ...defaultEntitlements(), keyStatus: "invalid" };
    }
    if (!res.ok) return { ...defaultEntitlements(), keyStatus: "unreachable" };
    const body = (await res.json()) as Entitlements;
    if (!Array.isArray(body.features)) return { ...defaultEntitlements(), keyStatus: "valid" };
    return { plan: body.plan, features: body.features, keyStatus: "valid" };
  } catch {
    return { ...defaultEntitlements(), keyStatus: "unreachable" };
  }
}
