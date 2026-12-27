import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCapture } from "../interaction-lab/all-for-adhd/capture.ts";

const TODAY = "2026-10-18";

test("decimal durations are read before numeric dates", () => {
  const cases: [string, string, Partial<ReturnType<typeof parseCapture>>][] = [
    ["ja", "1.5時間 勉強", { title: "勉強", date: "", minutes: 90 }],
    ["ja", "2.5時間 勉強", { title: "勉強", date: "", minutes: 150 }],
    ["ja", "1.5 時間 勉強", { title: "勉強", date: "", minutes: 90 }],
    ["ja", "1.5時間30分 勉強", { title: "勉強", date: "", minutes: 120 }],
    ["en", "1.5h study", { title: "study", date: "", minutes: 90 }],
    ["en", "1.5 hours study", { title: "study", date: "", minutes: 90 }],
    ["de", "1,5 Stunden lernen", { title: "lernen", date: "", minutes: 90 }],
    ["zh-Hant", "1.5小時 寫報告", { title: "寫報告", date: "", minutes: 90 }],
  ];
  for (const [locale, text, expected] of cases) {
    const parsed = parseCapture(text, TODAY, locale);
    for (const [key, value] of Object.entries(expected)) assert.equal(parsed[key as keyof typeof parsed], value, `${locale}: ${text} -> ${key}`);
    assert.equal("invalidDate" in parsed, false, `${locale}: ${text} should be valid`);
  }
});

test("decimal durations combine with explicit dates without moving the date", () => {
  const numeric = parseCapture("10/26 1.5時間 勉強", TODAY);
  assert.equal(numeric.date, "2026-10-26");
  assert.equal(numeric.minutes, 90);
  assert.equal(numeric.title, "勉強");

  const relative = parseCapture("明日 1.5時間 勉強", TODAY);
  assert.equal(relative.date, "2026-10-19");
  assert.equal(relative.minutes, 90);
  assert.equal(relative.title, "勉強");
});

test("ambiguous decimal dots stay in the title instead of becoming dates", () => {
  for (const [locale, text] of [["ja", "1.5 勉強"], ["en", "1.5 study"], ["de", "1.5 lernen"], ["ja", "12.5 勉強"]]) {
    const parsed = parseCapture(text, TODAY, locale);
    assert.equal(parsed.date, "", `${locale}: ${text}`);
    assert.equal(parsed.title, text, `${locale}: ${text}`);
    assert.equal("invalidDate" in parsed, false, `${locale}: ${text}`);
  }
  assert.equal(parseCapture("26.10 rendu", TODAY, "fr").date, "2026-10-26");
});

test("nonexistent calendar dates set invalidDate and keep the original date text", () => {
  const cases: [string, string][] = [
    ["ja", "2月30日 歯医者"],
    ["ja", "2月31日 会議"],
    ["ja", "4月31日 会議"],
    ["ja", "13月1日 会議"],
    ["ja", "2/30 歯医者"],
    ["ja", "2/32 歯医者"],
    ["ja", "13/1 会議"],
    ["ja", "0/5 会議"],
    ["fr", "30/2 rendu"],
    ["zh-Hant", "2月30日 看牙醫"],
  ];
  for (const [locale, text] of cases) {
    const parsed = parseCapture(text, TODAY, locale);
    assert.equal(parsed.invalidDate, true, `${locale}: ${text}`);
    assert.equal(parsed.date, "", `${locale}: ${text}`);
    assert.equal(parsed.title, text, `${locale}: ${text}`);
  }
});

test("invalid dates still allow time, duration and tags to be read", () => {
  const parsed = parseCapture("2月30日 15時 歯医者 30分 #health", TODAY);
  assert.equal(parsed.invalidDate, true);
  assert.equal(parsed.date, "");
  assert.equal(parsed.time, "15:00");
  assert.equal(parsed.minutes, 30);
  assert.deepEqual(parsed.tags, ["health"]);
  assert.equal(parsed.title, "2月30日 歯医者");
});

test("valid month ends and leap days remain accepted", () => {
  assert.equal(parseCapture("4/30 会議", "2027-01-01").date, "2027-04-30");
  assert.equal(parseCapture("12/31 会議", "2027-01-01").date, "2027-12-31");
  assert.equal(parseCapture("2/28 会議", "2027-01-01").date, "2027-02-28");

  const leap = parseCapture("2/29 会議", "2028-01-01");
  assert.equal(leap.date, "2028-02-29");
  assert.equal("invalidDate" in leap, false);

  assert.equal(parseCapture("2/29 会議", "2027-03-01").date, "2028-02-29");

  const nonLeap = parseCapture("2/29 会議", "2027-01-01");
  assert.equal(nonLeap.date, "");
  assert.equal(nonLeap.invalidDate, true);
  assert.equal(nonLeap.title, "2/29 会議");

  const century = parseCapture("2/29 会議", "2099-03-01");
  assert.equal(century.date, "");
  assert.equal(century.invalidDate, true);
});

test("clock times still win over durations and dates", () => {
  const japanese = parseCapture("15時30分 会議", TODAY);
  assert.equal(japanese.time, "15:30");
  assert.equal(japanese.minutes, 0);
  assert.equal(japanese.title, "会議");

  const mixed = parseCapture("15:30 1.5時間 会議", TODAY);
  assert.equal(mixed.time, "15:30");
  assert.equal(mixed.minutes, 90);
  assert.equal(mixed.title, "会議");
});

test("valid parses omit invalidDate so existing result shapes stay unchanged", () => {
  const parsed = parseCapture("牛乳を買う", TODAY);
  assert.deepEqual(parsed, { title: "牛乳を買う", date: "", time: "", minutes: 0, tags: [] });
  assert.equal("invalidDate" in parsed, false);
});
