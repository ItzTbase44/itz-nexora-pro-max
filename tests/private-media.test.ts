import { describe, expect, it } from "vitest";
import { parseByteRange } from "../src/worker/private-media";

describe("private media byte range parsing", () => {
  it("accepts bounded, open-ended, suffix, and null ranges", () => {
    expect(parseByteRange("bytes=10-19", 100)).toEqual({ start: 10, end: 19 });
    expect(parseByteRange("bytes=10-", 100)).toEqual({ start: 10, end: 99 });
    expect(parseByteRange("bytes=-12", 100)).toEqual({ start: 88, end: 99 });
    expect(parseByteRange("bytes=90-120", 100)).toEqual({ start: 90, end: 99 });
    expect(parseByteRange(null, 100)).toBeNull();
  });

  it("rejects malformed, multiple, and unsatisfiable ranges", () => {
    expect(parseByteRange("bytes=100-", 100)).toBe("invalid");
    expect(parseByteRange("bytes=20-10", 100)).toBe("invalid");
    expect(parseByteRange("bytes=1-2,4-5", 100)).toBe("invalid");
    expect(parseByteRange("items=1-3", 100)).toBe("invalid");
    expect(parseByteRange("bytes=-0", 100)).toBe("invalid");
  });
});
