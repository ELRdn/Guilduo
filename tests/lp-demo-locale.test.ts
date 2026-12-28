import assert from "node:assert/strict";
import test from "node:test";
import { getLocale, LOCALE_STORAGE_KEY, resetLocaleForTests } from "../i18n.ts";

test("LP demo hints are temporary, scoped to the demo, and respect a saved app language", () => {
  const saved = new Map<string, PropertyDescriptor | undefined>();
  const mock = (key: string, value: unknown) => {
    if (!saved.has(key)) saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, value });
  };
  let preference = "";
  const location = { search: "" };
  let app = true;
  try {
    mock("location", location);
    mock("navigator", { languages: ["en-US"] });
    mock("localStorage", { getItem: (key: string) => key === LOCALE_STORAGE_KEY ? preference : null });
    mock("sessionStorage", { getItem: () => null });
    mock("document", { querySelector: (selector: string) => app && selector === "#a4-root" ? {} : null });
    const locale = (query: string) => {
      location.search = query;
      resetLocaleForTests();
      return getLocale();
    };
    assert.equal(locale("?demo=1&lang=ja"), "ja");
    assert.equal(locale("?demo=1&lang=pt-BR"), "pt-BR");
    for (const search of ["", "?lang=ja", "?demo=0&lang=ja", "?demo=1&lang=unknown", "?demo=1&lang=ja&lang=fr"]) {
      assert.equal(locale(search), "en", search);
    }
    preference = "de";
    assert.equal(locale("?demo=1&lang=ja"), "de");
    app = false;
    preference = "";
    assert.equal(locale("?demo=1&lang=ja"), "en");
  } finally {
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
    resetLocaleForTests();
  }
});
