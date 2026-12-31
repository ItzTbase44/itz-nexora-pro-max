import { describe, expect, it } from "vitest";
import { formatBytes, formatDuration, qualityLabel } from "../src/app/format";
import { languageFromCode, nextPlayableMedia, parsePreferences } from "../src/app/preferences";
import { text } from "../src/app/locale";

describe("Mini App media metadata", () => {
  it("formats measured values and does not invent a quality label", () => {
    expect(formatDuration(125)).toBe("2:05");
    expect(formatDuration(null)).toBe("");
    expect(formatBytes(1024 * 1024)).toBe("1.0 MB");
    expect(qualityLabel({ width: 1920, height: 1080 })).toBe("1080p");
    expect(qualityLabel({ width: null, height: null })).toBe("Quality unavailable");
  });

  describe("Mini App preferences and accessible playback choices", () => {
    it("uses supported Telegram locale preferences and falls back safely", () => {
      expect(languageFromCode("bn-BD")).toBe("bn");
      expect(languageFromCode("fr")).toBe("en");
      expect(parsePreferences("{broken", "ur")).toEqual({ language: "ur", lightMode: false, autoNext: false });
      expect(parsePreferences('{"language":"ar","lightMode":true,"autoNext":true}')).toEqual({
        language: "ar",
        lightMode: true,
        autoNext: true,
      });
    });

    it("localizes navigation and only auto-advances within the supplied authorized catalog", () => {
      expect(text("hi", "favorites")).toBe("पसंदीदा");
      const catalog = [
        { id: "photo", media_type: "photo" },
        { id: "current", media_type: "video" },
        { id: "audio", media_type: "audio" },
        { id: "later", media_type: "video" },
      ];
      expect(nextPlayableMedia(catalog, "current", true)?.id).toBe("audio");
      expect(nextPlayableMedia(catalog, "current", false)).toBeNull();
      expect(nextPlayableMedia(catalog.slice(0, 2), "current", true)).toBeNull();
    });
  });
});
