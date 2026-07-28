// Extracts a tenant lookup key from a request host.
// - Custom domains resolve via the tenant_domains table (order.fyfmedical.com)
// - Dev/platform subdomains resolve by slug: <slug>.localhost:3000
export function parseHost(host: string): {
  kind: "slug" | "domain" | "none";
  value: string;
} {
  const hostname = host.split(":")[0].toLowerCase();
  if (hostname === "localhost" || hostname === "127.0.0.1") {
    return { kind: "none", value: "" };
  }
  if (hostname.endsWith(".localhost")) {
    return { kind: "slug", value: hostname.slice(0, -".localhost".length) };
  }
  return { kind: "domain", value: hostname };
}
