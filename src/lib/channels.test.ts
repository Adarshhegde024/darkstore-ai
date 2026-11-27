import { describe, expect, it } from "vitest";
import { addDays } from "./forecast";
import { channelAvailableQty, channelBreakdown, orderStats, storeMidnightIso, type ChannelLite } from "./channels";

const TODAY = "2026-11-27";
const ch = (id: string, commission_pct: number): ChannelLite => ({
  id, code: id, name: id.toUpperCase(), color: "#000000", commission_pct, kind: "quick_commerce",
});

describe("channelAvailableQty", () => {
  it("matches the database rule (percent buffer, then unit buffer, floored at 0)", () => {
    expect(channelAvailableQty(100, 0, 0)).toBe(100);
    expect(channelAvailableQty(5, 10, 1)).toBe(3); // floor(4.5) - 1
    expect(channelAvailableQty(5, 50, 0)).toBe(2);
    expect(channelAvailableQty(1, 0, 1)).toBe(0);
    expect(channelAvailableQty(-3, 0, 0)).toBe(0);
  });
});

describe("channelBreakdown", () => {
  it("sums the last 7 full days, applies commission and computes share & week-over-week", () => {
    const daily = [
      { channel_id: "z", day: addDays(TODAY, -1), units: 10, revenue: 1000 },
      { channel_id: "z", day: addDays(TODAY, -3), units: 10, revenue: 1000 },
      { channel_id: "z", day: addDays(TODAY, -9), units: 10, revenue: 1000 }, // previous week
      { channel_id: "b", day: addDays(TODAY, -2), units: 5, revenue: 2000 },
      { channel_id: "b", day: TODAY, units: 99, revenue: 9999 }, // today excluded
      { channel_id: null, day: addDays(TODAY, -1), units: 1, revenue: 1 },
    ];
    const rows = channelBreakdown([ch("z", 20), ch("b", 10), ch("d", 0)], daily, TODAY);
    expect(rows.map((r) => r.channel.id)).toEqual(["z", "b", "d"]);
    const z = rows[0];
    expect(z).toMatchObject({ units: 20, revenue: 2000, commission: 400, net: 1600, sharePct: 50, unitsWowPct: 100 });
    expect(rows[1]).toMatchObject({ units: 5, revenue: 2000, commission: 200, net: 1800, unitsWowPct: null });
    expect(rows[2]).toMatchObject({ units: 0, revenue: 0, sharePct: 0 });
  });
});

describe("orderStats", () => {
  it("counts today's orders, fill rate, revenue and delivery time", () => {
    const since = storeMidnightIso(TODAY);
    expect(since).toBe("2026-11-26T18:30:00.000Z");
    const at = (h: number, m = 0) => new Date(`${TODAY}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+05:30`).toISOString();
    const s = orderStats(
      [
        { channel_id: "z", status: "delivered", total: 100, placed_at: at(9), delivered_at: at(9, 12) },
        { channel_id: "z", status: "accepted", total: 50, placed_at: at(10), delivered_at: null },
        { channel_id: "b", status: "rejected", total: 0, placed_at: at(10), delivered_at: null },
        { channel_id: "b", status: "cancelled", total: 80, placed_at: at(11), delivered_at: null },
        { channel_id: "b", status: "delivered", total: 999, placed_at: "2026-11-26T10:00:00Z", delivered_at: null }, // yesterday
      ],
      since,
    );
    expect(s).toMatchObject({ orders: 4, accepted: 3, rejected: 1, cancelled: 1, open: 1, revenue: 150, fillRatePct: 75, avgDeliveryMin: 12 });
    expect(s.byChannel.get("b")).toBe(2);
  });

  it("returns nulls when there is nothing to measure", () => {
    expect(orderStats([], storeMidnightIso(TODAY))).toMatchObject({ orders: 0, fillRatePct: null, avgDeliveryMin: null });
  });
});
