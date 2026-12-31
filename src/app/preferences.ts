export type AppLanguage = "en" | "bn" | "ar" | "hi" | "ur";

export interface AppPreferences {
  language: AppLanguage;
  lightMode: boolean;
  autoNext: boolean;
}

export const defaultPreferences: AppPreferences = {
  language: "en",
  lightMode: false,
  autoNext: false,
};

const languages: AppLanguage[] = ["en", "bn", "ar", "hi", "ur"];

export function languageFromCode(value: string | undefined): AppLanguage {
  const prefix = value?.toLowerCase().split("-")[0];
  return languages.find((language) => language === prefix) ?? "en";
}

export function parsePreferences(value: string | null, language: AppLanguage = "en"): AppPreferences {
  if (!value) return { ...defaultPreferences, language };
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed !== "object" || parsed === null) return { ...defaultPreferences, language };
    const stored = parsed as Record<string, unknown>;
    return {
      language: languages.includes(stored.language as AppLanguage) ? stored.language as AppLanguage : language,
      lightMode: typeof stored.lightMode === "boolean" ? stored.lightMode : defaultPreferences.lightMode,
      autoNext: typeof stored.autoNext === "boolean" ? stored.autoNext : defaultPreferences.autoNext,
    };
  } catch {
    return { ...defaultPreferences, language };
  }
}

export function nextPlayableMedia<T extends { id: string; media_type: string }>(
  catalog: readonly T[],
  currentId: string,
  enabled: boolean,
): T | null {
  if (!enabled) return null;
  const currentIndex = catalog.findIndex((item) => item.id === currentId);
  if (currentIndex < 0) return null;
  return catalog.slice(currentIndex + 1).find((item) =>
    item.media_type === "video" || item.media_type === "audio",
  ) ?? null;
}
