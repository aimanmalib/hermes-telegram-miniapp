import { afterEach, describe, expect, it } from "vitest";
import { DICTS, initLang, LANGS, langFromCode, pickLang, setLang, STORAGE_KEY, t, tList, type Dict } from "./index";
import { DEMO_TEXT } from "./demo-banner";
import { formatRelative, formatUptime, formatWhen } from "../utils";

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("language files", () => {
  const [base, ...others] = LANGS;
  const baseDict = DICTS[base] as Dict;

  // A language may add the plural forms its grammar needs ("few", "many"…) next to a base plural key.
  const PLURAL_FORMS = ["zero", "two", "few", "many"];
  const isExtraPluralForm = (key: string) => {
    const dot = key.lastIndexOf(".");
    return PLURAL_FORMS.includes(key.slice(dot + 1)) && `${key.slice(0, dot)}.other` in baseDict;
  };

  it.each(others)("%s has the same keys as the base language, plus plural forms", (lang) => {
    const keys = Object.keys(DICTS[lang]);
    expect(keys.filter((k) => !isExtraPluralForm(k)).sort()).toEqual(Object.keys(baseDict).sort());
  });

  it.each(others)("%s extra plural forms keep the placeholders of their key", (lang) => {
    const dict = DICTS[lang] as Dict;
    const diff = Object.keys(dict).filter(isExtraPluralForm)
      .filter((k) => placeholders(dict[k]).join() !== placeholders(baseDict[`${k.slice(0, k.lastIndexOf("."))}.other`]).join());
    expect(diff).toEqual([]);
  });

  it.each(LANGS)("%s has no empty strings", (lang) => {
    const empty = Object.entries(DICTS[lang] as Dict).filter(([, v]) => !v.trim());
    expect(empty).toEqual([]);
  });

  it.each(others)("%s uses the same {placeholders} as the base language", (lang) => {
    const dict = DICTS[lang] as Dict;
    const diff = Object.keys(baseDict).filter((k) => placeholders(dict[k]).join() !== placeholders(baseDict[k]).join());
    expect(diff).toEqual([]);
  });

  it.each(LANGS)("%s declares a short label, a name and a valid locale", (lang) => {
    const d = DICTS[lang] as Dict;
    expect(d["meta.short"]).toBeTruthy();
    expect(d["meta.name"]).toBeTruthy();
    expect(() => new Intl.NumberFormat(d["meta.locale"])).not.toThrow();
  });
});

describe("demo pill", () => {
  it("has a non-empty pill label and detail for every language", () => {
    expect(Object.keys(DEMO_TEXT).sort()).toEqual([...LANGS].sort());
    for (const lang of LANGS) {
      expect(DEMO_TEXT[lang].pill.trim()).not.toBe("");
      expect(DEMO_TEXT[lang].detail.trim()).not.toBe("");
    }
  });

  it("keeps the pill short enough for a 320 px header", () => {
    for (const lang of LANGS) expect(DEMO_TEXT[lang].pill.length).toBeLessThanOrEqual(14);
  });
});

describe("picking the language", () => {
  it("prefers the saved choice, then Telegram's language_code, then English", () => {
    expect(pickLang("ms", "en")).toBe("ms");
    expect(pickLang("en", "ms")).toBe("en");
    expect(pickLang(null, "ms")).toBe("ms");
    expect(pickLang(undefined, "ms-MY")).toBe("ms");
    expect(pickLang("xx", "en-GB")).toBe("en");
    expect(pickLang(null, "id")).toBe("en");
    expect(pickLang(null, undefined)).toBe("en");
  });

  it("maps BCP-47 codes to a supported language", () => {
    expect(langFromCode("MS_my")).toBe("ms");
    expect(langFromCode("ru-RU")).toBe("ru");
    expect(langFromCode("fr")).toBeNull();
    expect(langFromCode("")).toBeNull();
  });
});

describe("saving the choice", () => {
  const store = new Map<string, string>();
  const fake = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  };

  afterEach(() => {
    store.clear();
    Reflect.deleteProperty(globalThis, "localStorage");
    initLang(null);
  });

  it("remembers the switcher choice over Telegram's language", () => {
    Object.defineProperty(globalThis, "localStorage", { value: fake, configurable: true });
    setLang("ms");
    expect(store.get(STORAGE_KEY)).toBe("ms");
    initLang("en");
    expect(t("tab.sessions")).toBe(DICTS.ms["tab.sessions"]);
  });

  it("uses an override (demo ?lang=) without saving it", () => {
    Object.defineProperty(globalThis, "localStorage", { value: fake, configurable: true });
    initLang("en", "ms");
    expect(t("tab.sessions")).toBe(DICTS.ms["tab.sessions"]);
    expect(store.has(STORAGE_KEY)).toBe(false);
  });
});

describe("t()", () => {
  afterEach(() => initLang(null));

  it("fills placeholders, formats numbers per locale and picks plural forms", () => {
    expect(t("cron.stopped", { name: "Backup" }, "en")).toBe('Stopped "Backup".');
    expect(t("status.sessionCount", { count: 1 }, "en")).toBe("1 session");
    expect(t("status.sessionCount", { count: 1200 }, "en")).toBe("1,200 sessions");
    expect(t("common.msgs", { count: 3 }, "ms")).toBe("3 mesej");
  });

  it("returns the key for a missing entry and keeps unknown placeholders", () => {
    expect(t("no.such.key", undefined, "ms")).toBe("no.such.key");
    expect(t("cron.stopped", {}, "en")).toBe('Stopped "{name}".');
  });

  it("switches the formatters' words with the language", () => {
    const now = Date.now() / 1000;
    initLang("ms");
    expect(formatRelative(now - 3 * 3600)).toBe("3 jam lalu");
    expect(formatWhen(now + 10 * 60 + 5)).toBe("10 min lagi");
    expect(formatUptime(2 * 86400 + 3 * 3600)).toBe("2h 3j");
    initLang("en");
    expect(formatRelative(now - 3 * 3600)).toBe("3h ago");
  });
});

describe("keys built at run time", () => {
  it.each(LANGS)("%s has a label for every schedule chip and delivery target", async (lang) => {
    const { SCHEDULE_PRESETS, DELIVER_PRESETS } = await import("../tabs/CronForm");
    const dict = DICTS[lang] as Dict;
    const keys = [
      ...SCHEDULE_PRESETS.map((p) => `cron.preset.${p.label}`),
      ...DELIVER_PRESETS.map((d) => `cron.deliver.${d}`),
    ];
    expect(keys.filter((k) => !dict[k])).toEqual([]);
  });

  it("reads numbered lists up to the first gap, the same length in every language", () => {
    const lengths = LANGS.map((lang) => tList("ask.preset", lang).length);
    expect(lengths[0]).toBeGreaterThan(0);
    expect(new Set(lengths).size).toBe(1);
    expect(tList("no.such.list")).toEqual([]);
  });
});

describe("Russian plurals", () => {
  it.each([
    [1, "1 сессия"], [2, "2 сессии"], [5, "5 сессий"], [11, "11 сессий"], [21, "21 сессия"], [24, "24 сессии"], [0, "0 сессий"],
  ])("%i → %s", (count, text) => {
    expect(t("status.sessionCount", { count }, "ru")).toBe(text);
  });
});
