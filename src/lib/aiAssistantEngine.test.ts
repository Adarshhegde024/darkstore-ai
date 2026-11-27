import { describe, it, expect } from "vitest";
import {
  buildLocalStoreContext,
  generateLocalAssistantResponse,
  streamLocalAssistantResponse,
} from "./aiAssistantEngine";
import { localDataEngine } from "./localDataEngine";

describe("AI Assistant Local Reasoning Engine", () => {
  const stores = localDataEngine.getStores();
  const ds01 = stores.find((s) => s.code === "DS-01")!;
  const ds02 = stores.find((s) => s.code === "DS-02")!;

  it("builds rich contextual store data snapshot", () => {
    const ctx = buildLocalStoreContext(ds02.id);
    expect(ctx.currentStore.code).toBe("DS-02");
    expect(ctx.products.length).toBe(8);
    expect(ctx.topSellers.length).toBe(8);
    expect(ctx.topSellers[0].units7d).toBeGreaterThan(0);
  });

  it("handles greetings warmly with live store stats", () => {
    const res = generateLocalAssistantResponse("hello", ds02.id);
    expect(res).toContain("AI Operations Assistant");
    expect(res).toContain("DS-02");
    expect(res).toContain("Active SKUs");
  });

  it("identifies low stock and recommends calculated reorder quantities", () => {
    const res = generateLocalAssistantResponse("What's running low?", ds02.id);
    expect(res).toContain("running low");
    // In DS-02, Amul Milk 1L has 18 units with threshold 50
    expect(res).toContain("Amul Milk 1L");
    expect(res.toLowerCase()).toContain("reorder");
  });

  it("ranks top sellers with units and revenue", () => {
    const res = generateLocalAssistantResponse("Top sellers this week?", ds01.id);
    expect(res).toContain("top-selling SKUs");
    expect(res).toContain("units sold");
  });

  it("evaluates cross-store shortage coverage and transfers", () => {
    const res = generateLocalAssistantResponse("Can another store cover our shortages?", ds02.id);
    expect(res).toContain("inter-store transfer");
  });

  it("generates category-specific weekend demand forecast", () => {
    const res = generateLocalAssistantResponse("Weekend forecast?", ds01.id);
    expect(res).toContain("Weekend Demand Forecast");
    expect(res).toContain("Beverages");
    expect(res).toContain("Snacks");
  });

  it("streams response chunks seamlessly", async () => {
    const chunks: string[] = [];
    const full = await streamLocalAssistantResponse("hello", ds01.id, (delta) => {
      chunks.push(delta);
    });

    expect(chunks.length).toBeGreaterThan(1);
    expect(full).toBe(chunks.join(""));
  });
});
