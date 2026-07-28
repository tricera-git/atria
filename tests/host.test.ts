import { describe, expect, it } from "vitest";
import { parseHost } from "@/lib/host";

describe("parseHost", () => {
  it("treats bare localhost as no tenant (platform context)", () => {
    expect(parseHost("localhost:3000")).toEqual({ kind: "none", value: "" });
    expect(parseHost("127.0.0.1:3000")).toEqual({ kind: "none", value: "" });
  });

  it("resolves dev subdomains to tenant slugs", () => {
    expect(parseHost("fyf-medical.localhost:3000")).toEqual({
      kind: "slug",
      value: "fyf-medical",
    });
  });

  it("treats real hostnames as custom domains", () => {
    expect(parseHost("order.fyfmedical.com")).toEqual({
      kind: "domain",
      value: "order.fyfmedical.com",
    });
  });

  it("normalizes case", () => {
    expect(parseHost("Order.FYFMedical.com")).toEqual({
      kind: "domain",
      value: "order.fyfmedical.com",
    });
  });
});
