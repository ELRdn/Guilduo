export type Hit = {
  path: string;
  title: string;
  nav: string;
  description: string;
  group: string;
  category: string;
  location: string;
  mobileLocation?: string;
  keywords: string[];
  text: string;
  tools?: string[];
  actions?: string[];
};
export type Match = { item: Hit; tool?: string; weight: number };
export const normalize = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\s·・\-‐_›\/]+/gu, "")
    .normalize("NFC");
export function validIndex(value: unknown, base: string): value is Hit[] {
  if (!Array.isArray(value) || !value.length) return false;
  return value.every(
    (v: Hit) =>
      v &&
      ["path", "title", "nav", "description", "group", "category", "location", "text"].every(
        (k) => typeof v[k as keyof Hit] === "string",
      ) &&
      /^[a-z-]+$/.test(v.group) &&
      (v.mobileLocation === undefined || typeof v.mobileLocation === "string") &&
      v.path.startsWith(base) &&
      /^(?:[a-z][a-z0-9-]*\/)?$/.test(v.path.slice(base.length)) &&
      Array.isArray(v.keywords) &&
      v.keywords.every((k) => typeof k === "string") &&
      (!v.actions || (Array.isArray(v.actions) && v.actions.every((k) => typeof k === "string"))) &&
      (!v.tools ||
        (Array.isArray(v.tools) && v.tools.every((k) => typeof k === "string" && /^[a-z0-9_-]+$/i.test(k)))),
  );
}

function contains(value: string, query: string): boolean {
  return query === "quest" ? value.replaceAll("request", "").includes(query) : value.includes(query);
}
export function createSearch(source: Hit[]) {
  const items = source.map((item) => ({
    item,
    title: normalize(item.title),
    nav: normalize(item.nav),
    words: item.keywords.map(normalize),
    actions: item.actions?.map(normalize),
    location: normalize(item.location + " " + (item.mobileLocation ?? "")),
    category: normalize(item.category),
    description: normalize(item.description),
    body: normalize(item.text),
    tools: item.tools?.map((t) => [normalize(t), t] as const),
  }));
  return (text: string, group = ""): Match[] => {
    const query = normalize(text),
      terms = text.trim().split(/\s+/).slice(0, 12).map(normalize).filter(Boolean);
    const found: Match[] = [];
    for (const r of items) {
      if (group && r.item.group !== group) continue;
      if (!query) {
        found.push({ item: r.item, weight: 1 });
        continue;
      }
      const tool = r.tools?.find(([v]) => v === query)?.[1];
      function score(q: string) {
        if (r.title === q) return 4300;
        if (r.actions?.includes(q)) return 4000;
        if (r.words[0] === q) return 2900;
        if (r.nav === q) return 2600;
        if (r.words.includes(q)) return 2400;
        if (r.title.startsWith(q) || r.nav.startsWith(q)) return 1000;
        if (contains(r.title, q) || contains(r.nav, q)) return 880;
        if (r.words.some((s) => contains(s, q))) return 620;
        if (contains(r.location, q)) return 480;
        if (contains(r.description, q)) return 390;
        if (contains(r.category, q)) return 300;
        return contains(r.body, q) ? 150 : 0;
      }
      const full = tool ? 5000 : score(query);
      const weight = full || (terms.length > 1 ? Math.min(...terms.map(score)) / 2 : 0);
      if (weight) found.push({ item: r.item, tool, weight });
    }
    const ranked = found.sort((a, b) => b.weight - a.weight);
    return ranked.filter((m) => m.weight > 150).length >= 10 ? ranked.filter((m) => m.weight > 150) : ranked;
  };
}
