/**
 * Incremental parser for OpenAI-style chat completion SSE streams.
 * Feed raw text chunks with push(); call flush() when the stream ends.
 */
export function createSSEParser(onDelta: (text: string) => void) {
  let buffer = "";
  let done = false;

  const handleLine = (raw: string): boolean => {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (!line || line.startsWith(":") || !line.startsWith("data:")) return true;
    const payload = line.slice(5).trim();
    if (payload === "[DONE]") {
      done = true;
      return true;
    }
    try {
      const delta = JSON.parse(payload)?.choices?.[0]?.delta?.content;
      if (typeof delta === "string" && delta) onDelta(delta);
      return true;
    } catch {
      return false; // malformed event
    }
  };

  return {
    get done() {
      return done;
    },
    push(chunk: string) {
      buffer += chunk;
      let nl: number;
      while (!done && (nl = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        handleLine(line); // a newline-terminated line is complete; malformed ones are skipped
      }
    },
    flush() {
      if (done) return;
      for (const line of buffer.split("\n")) handleLine(line);
      buffer = "";
    },
  };
}
