import { describe, expect, it } from "vitest";
import type { UserRole } from "@/contexts/AuthContext";

function checkPermissions(role: UserRole, storeId?: string | null, assignedStoreId?: string | null) {
  const isAdmin = role === "admin";
  const isManager = role === "manager";
  const isPicker = role === "picker";

  return {
    canManageNetwork: isAdmin,
    canCreatePO: isAdmin || isManager,
    canAddStore: isAdmin,
    canConfigureChannels: isAdmin || isManager,
    canPackOrders: true,
    canAdjustStock: true,
    canManageStore: (targetStoreId?: string | null) => {
      if (isAdmin) return true;
      if (isManager) {
        if (!assignedStoreId || !targetStoreId) return true;
        return assignedStoreId === targetStoreId;
      }
      return false;
    },
  };
}

describe("Role-Based Access Control (RBAC)", () => {
  it("grants full system permissions to Administrator", () => {
    const admin = checkPermissions("admin");
    expect(admin.canManageNetwork).toBe(true);
    expect(admin.canCreatePO).toBe(true);
    expect(admin.canAddStore).toBe(true);
    expect(admin.canConfigureChannels).toBe(true);
    expect(admin.canPackOrders).toBe(true);
    expect(admin.canAdjustStock).toBe(true);
    expect(admin.canManageStore("DS-01")).toBe(true);
    expect(admin.canManageStore("DS-02")).toBe(true);
  });

  it("restricts Store Manager from global network creation but allows store POs", () => {
    const manager = checkPermissions("manager", "DS-01", "DS-01");
    expect(manager.canManageNetwork).toBe(false);
    expect(manager.canCreatePO).toBe(true);
    expect(manager.canAddStore).toBe(false);
    expect(manager.canConfigureChannels).toBe(true);
    expect(manager.canPackOrders).toBe(true);
    expect(manager.canAdjustStock).toBe(true);
    expect(manager.canManageStore("DS-01")).toBe(true);
    expect(manager.canManageStore("DS-02")).toBe(false);
  });

  it("restricts Warehouse Picker to floor fulfillment and cycle counts", () => {
    const picker = checkPermissions("picker", "DS-01", "DS-01");
    expect(picker.canManageNetwork).toBe(false);
    expect(picker.canCreatePO).toBe(false);
    expect(picker.canAddStore).toBe(false);
    expect(picker.canConfigureChannels).toBe(false);
    expect(picker.canPackOrders).toBe(true);
    expect(picker.canAdjustStock).toBe(true);
    expect(picker.canManageStore("DS-01")).toBe(false);
  });
});
