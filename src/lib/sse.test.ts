import { describe, expect, it } from "vitest";
import { createSSEParser } from "./sse";

const evt = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;

describe("createSSEParser", () => {
  it("emits deltas across arbitrary chunk boundaries", () => {
    const out: string[] = [];
    const p = createSSEParser((d) => out.push(d));
    const stream = `: keepalive\n${evt("Hel")}${evt("lo")}\r\n${evt(" world")}data: [DONE]\n\n`;
    for (let i = 0; i < stream.length; i += 7) p.push(stream.slice(i, i + 7));
    p.flush();
    expect(out.join("")).toBe("Hello world");
    expect(p.done).toBe(true);
  });

  it("ignores events after [DONE] and handles a trailing line without newline", () => {
    const out: string[] = [];
    const p = createSSEParser((d) => out.push(d));
    p.push(evt("a") + `data: ${JSON.stringify({ choices: [{ delta: { content: "b" } }] })}`);
    p.flush();
    expect(out).toEqual(["a", "b"]);

    const q = createSSEParser((d) => out.push(d));
    q.push("data: [DONE]\n" + evt("ignored"));
    q.flush();
    expect(out).toEqual(["a", "b"]);
  });
});

describe("createSSEParser robustness", () => {
  it("skips a malformed event instead of stalling", () => {
    const out: string[] = [];
    const p = createSSEParser((d) => out.push(d));
    p.push("data: {not json}\n" + evt("ok"));
    p.flush();
    expect(out).toEqual(["ok"]);
  });
});
