import { describe, expect, it } from "vitest";
import {
  ALL_PERMISSIONS,
  ROLE_TEMPLATES,
  isPermissionKey,
  resolvePermissions,
} from "@/lib/permissions";

describe("resolvePermissions", () => {
  it("returns role permissions when there are no overrides", () => {
    const result = resolvePermissions(["catalog:manage", "reports:view"]);
    expect(result).toEqual(new Set(["catalog:manage", "reports:view"]));
  });

  it("adds per-user grants on top of the role", () => {
    const result = resolvePermissions(["reports:view"], ["pricing:control"]);
    expect(result.has("pricing:control")).toBe(true);
    expect(result.has("reports:view")).toBe(true);
  });

  it("revokes win over both role permissions and grants", () => {
    const result = resolvePermissions(
      ["reports:view", "refunds:manage"],
      ["refunds:manage"],
      ["refunds:manage"],
    );
    expect(result.has("refunds:manage")).toBe(false);
    expect(result.has("reports:view")).toBe(true);
  });
});

describe("permission registry", () => {
  it("role templates only reference registered permission keys", () => {
    for (const template of ROLE_TEMPLATES) {
      for (const key of template.permissions) {
        expect(isPermissionKey(key)).toBe(true);
      }
    }
  });

  it("Super Admin template covers every permission", () => {
    const superAdmin = ROLE_TEMPLATES.find((t) => t.name === "Super Admin");
    expect(superAdmin?.permissions).toEqual(ALL_PERMISSIONS);
  });
});
