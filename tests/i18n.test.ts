import { beforeEach, describe, expect, it } from "vitest";
import { fmtNum, getLang, setLang, t } from "../src/i18n/index";

describe("i18n", () => {
  beforeEach(() => {
    localStorage.clear();
    setLang("en");
  });

  it("defaults to English when no stored language is present", () => {
    localStorage.clear();
    expect(getLang()).toBe("en");
    expect(t("Open Studio")).toBe("Open Studio");
    expect(t("Studio")).toBe("Studio");
  });

  it("interpolates template variables", () => {
    expect(t("Preparing {k} of {n}…", { k: 2, n: 5 })).toBe("Preparing 2 of 5…");
  });

  it("falls back to key and still interpolates unknown keys", () => {
    expect(t("Custom {name}", { name: "Vase" })).toBe("Custom Vase");
  });

  it("switches to Portuguese and formats numbers with locale separators", () => {
    setLang("pt");
    expect(getLang()).toBe("pt");
    expect(t("Studio")).toBe("Estúdio");
    expect(t("Open Studio")).toBe("Abrir Estúdio");
    expect(t("Preparing {k} of {n}…", { k: 2, n: 5 })).toBe("Preparando 2 de 5…");
    expect(fmtNum(1.5, 1)).toBe("1,5");
    expect(fmtNum(1234.56, 2)).toBe("1.234,56");
  });

  it("formats numbers in English with dot decimal separator", () => {
    setLang("en");
    expect(fmtNum(1.5, 1)).toBe("1.5");
  });
});
