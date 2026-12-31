import { describe, expect, it } from "vitest";
import { formatBytes, formatDuration, qualityLabel } from "../src/app/format";

describe("Mini App media metadata", () => {
  it("formats measured values and does not invent a quality label", () => {
    expect(formatDuration(125)).toBe("2:05");
    expect(formatDuration(null)).toBe("");
    expect(formatBytes(1024 * 1024)).toBe("1.0 MB");
    expect(qualityLabel({ width: 1920, height: 1080 })).toBe("1080p");
    expect(qualityLabel({ width: null, height: null })).toBe("Quality unavailable");
  });
});
