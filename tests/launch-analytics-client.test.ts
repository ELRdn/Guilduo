import assert from "node:assert/strict";
import { test } from "node:test";

const loadClient = async () => {
  const modulePath: string = "../launch-analytics-client.ts";
  return await import(modulePath) as {
    analyticsText(key: string, locale: string): string;
    mountLpMeasurement(): void;
  };
};

const copyKeys = ["title", "description", "allow", "deny", "withdraw", "granted", "denied", "unknown", "failed", "privacy", "loading", "retry", "paused"];
const locales = ["ja", "en", "es", "pt-BR", "fr", "de", "ko", "zh-Hans", "zh-Hant", "ru"];

test("analytics copy covers all ten locales with a Traditional Chinese catalog", async () => {
  const { analyticsText } = await loadClient();
  for (const locale of locales) {
    for (const key of copyKeys) {
      const value = analyticsText(key, locale);
      assert.ok(value.trim(), `${locale}:${key} is not empty`);
      if (locale !== "en") assert.notEqual(value, analyticsText(key, "en"), `${locale}:${key} must not fall back to English`);
    }
  }
  assert.equal(analyticsText("retry", "zh-Hant"), "重試");
  assert.match(analyticsText("paused", "zh-Hant"), /使用統計已暫停/);
  assert.match(analyticsText("description", "zh-Hant"), /隨機統計ID/);
  assert.doesNotMatch(analyticsText("description", "zh-Hant"), /随机|统计|账户/);
  assert.notEqual(analyticsText("withdraw", "zh-Hant"), analyticsText("withdraw", "zh-Hans"));
});

interface FakeNode {
  tagName: string;
  textContent: string | null;
  href: string;
  className: string;
  type: string;
  disabled: boolean;
  dataset: Record<string, string>;
  children: FakeNode[];
  setAttribute(name: string, value: string): void;
  append(...children: FakeNode[]): void;
  before(...children: FakeNode[]): void;
  addEventListener(name: string, listener: () => void): void;
}

const fakeNode = (tagName: string): FakeNode => ({
  tagName, textContent: null, href: "", className: "", type: "", disabled: false, dataset: {}, children: [],
  setAttribute() {},
  append(...children) { this.children.push(...children); },
  before(...children) { this.children.push(...children); },
  addEventListener() {},
});

test("LP analytics consent renders Traditional Chinese labels and description", async () => {
  const { mountLpMeasurement } = await loadClient();
  const restoreKeys = ["document", "location", "localStorage", "QuestForgeConfig"] as const;
  const previous = restoreKeys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
  const footer = fakeNode("footer");
  let mounted: FakeNode | undefined;
  const fakeDocument = {
    documentElement: { lang: "zh-Hant", dir: "ltr" },
    createElement(tagName: string) {
      const node = fakeNode(tagName);
      if (tagName === "section") mounted = node;
      return node;
    },
    querySelector(selector: string) { return selector === ".site-footer" ? footer : null; },
    querySelectorAll() { return []; },
  };
  const fakeLocation = { hostname: "guilduo.com", search: "", href: "https://guilduo.com/" };
  const values = new Map<string, string>();
  const fakeStorage = {
    getItem(key: string) { return values.get(key) ?? null; },
    setItem(key: string, value: string) { values.set(key, value); },
    removeItem(key: string) { values.delete(key); },
  };
  Object.defineProperty(globalThis, "document", { configurable: true, writable: true, value: fakeDocument });
  Object.defineProperty(globalThis, "location", { configurable: true, writable: true, value: fakeLocation });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true, value: fakeStorage });
  Object.defineProperty(globalThis, "QuestForgeConfig", { configurable: true, writable: true, value: { analyticsEnabled: true, gatewayUrl: "https://api.guilduo.com" } });
  try {
    mountLpMeasurement();
    const section = mounted;
    assert.ok(section, "consent section was mounted");
    const [title, description, status, controls, privacy] = section.children;
    assert.equal(title?.textContent, "選用使用統計");
    assert.equal(description?.textContent, "同意後，會儲存隨機造訪 ID、已允許來源和前往應用程式的點擊，最長 90 天。註冊、已儲存活動和付款只有在應用程式中另行同意後才會關聯。拒絕不影響服務，也不使用廣告像素。");
    assert.equal(status?.textContent, "未選擇");
    assert.deepEqual(controls?.children.map(node => node.textContent), ["同意", "拒絕"]);
    assert.equal(privacy?.textContent, "隱私");
  } finally {
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
