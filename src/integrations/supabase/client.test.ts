import { describe, it, expect } from "vitest";
import { sanitizeSupabaseUrl, sanitizeSupabaseKey } from "./client";

describe("Supabase Client Sanitizer", () => {
  it("auto-corrects ttps:// missing leading h", () => {
    expect(sanitizeSupabaseUrl("ttps://otqfnajmsemlbsilqtki.supabase.co")).toBe(
      "https://otqfnajmsemlbsilqtki.supabase.co"
    );
  });

  it("auto-corrects ttp:// missing leading h", () => {
    expect(sanitizeSupabaseUrl("ttp://example.supabase.co")).toBe(
      "http://example.supabase.co"
    );
  });

  it("prefixes https:// when protocol is missing", () => {
    expect(sanitizeSupabaseUrl("my-store.supabase.co")).toBe(
      "https://my-store.supabase.co"
    );
  });

  it("strips trailing slashes cleanly", () => {
    expect(sanitizeSupabaseUrl("https://my-store.supabase.co///")).toBe(
      "https://my-store.supabase.co"
    );
  });

  it("falls back safely on undefined, null, or empty string", () => {
    expect(sanitizeSupabaseUrl("")).toBe("https://otqfnajmsemlbsilqtki.supabase.co");
    expect(sanitizeSupabaseUrl(undefined)).toBe("https://otqfnajmsemlbsilqtki.supabase.co");
  });

  it("sanitizes keys or provides safe fallback", () => {
    expect(sanitizeSupabaseKey("  my-key-123  ")).toBe("my-key-123");
    expect(sanitizeSupabaseKey("")).toMatch(/^ey/);
    expect(sanitizeSupabaseKey(undefined)).toMatch(/^ey/);
  });
});
