import "./styles.css";
import "../public-measurement";
import { createSearch, normalize, validIndex } from "./search.ts";
import type { Match } from "./search.ts";

const one = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document) =>
  root.querySelector<T>(selector);
const all = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document) => [
  ...root.querySelectorAll<T>(selector),
];
const doc = document.documentElement,
  lang = doc.lang;
const u = JSON.parse(one("#docs-strings")!.textContent!) as Record<string, string>;
const narrow = matchMedia("(max-width:950px)"),
  compact = matchMedia("(max-width:1180px)"),
  phone = matchMedia("(max-width:800px)");
const system = matchMedia("(prefers-color-scheme:light)");
const root = lang === "ja" ? "/docs/" : `/docs/${lang.toLowerCase()}/`;
const focus = (el: HTMLElement | null | undefined) => el?.focus({ preventScroll: true });
const setState = (el: HTMLElement, on: boolean) => el.setAttribute("aria-pressed", String(on));
const action = (name: string) => one<HTMLButtonElement>(`[data-action="${name}"]`);
const strings = (key: string, n: number) => u[key].replace("{n}", String(n));
let feedbackTimer: number;
function say(message: string) {
  const status = one("#docs-copy-status")!;
  status.textContent = message;
  clearTimeout(feedbackTimer);
  feedbackTimer = window.setTimeout(() => (status.textContent = ""), 2600);
}

type Mode = "dark" | "light" | "system";
function getTheme(): Mode {
  try {
    const k = localStorage.getItem("guilduo-docs-theme");
    if (k === "light" || k === "system") return k;
  } catch {
    /* The theme menu also works with storage disabled. */
  }
  return "dark";
}
let theme = getTheme();
let device: "phone" | "pc" = phone.matches ? "phone" : "pc";
let manualDevice = false;
function updateTheme() {
  doc.dataset.theme = theme === "system" ? (system.matches ? "light" : "dark") : theme;
  for (const btn of all<HTMLButtonElement>("[data-tone]")) setState(btn, btn.dataset.tone === theme);
  updatePictures();
}
function closeMenus(except?: HTMLDetailsElement) {
  for (const m of all<HTMLDetailsElement>(".pop[open]")) if (m !== except) m.open = false;
}
for (const menu of all<HTMLDetailsElement>(".pop")) {
  menu.addEventListener("toggle", () => {
    if (menu.open) closeMenus(menu);
  });
  menu.addEventListener("focusout", (ev) => {
    if (ev.relatedTarget instanceof Element && !menu.contains(ev.relatedTarget)) menu.open = false;
  });
}
for (const themeButton of all<HTMLButtonElement>("[data-tone]"))
  themeButton.addEventListener("click", () => {
    theme = themeButton.dataset.tone as Mode;
    try {
      localStorage.setItem("guilduo-docs-theme", theme);
    } catch {
      /* optional preference */
    }
    updateTheme();
    closeMenus();
    focus(one(".tones summary"));
  });
system.addEventListener("change", updateTheme);
function syncLanguages() {
  const fragment = location.hash;
  for (const link of all<HTMLAnchorElement>("[data-language-switch]")) link.hash = fragment;
}
syncLanguages();
window.addEventListener("hashchange", syncLanguages);
// A keyboard activation can follow an in-page link before hashchange fires.
// Read the fragment at the moment the visitor uses the language menu.
one(".langs")?.addEventListener("click", syncLanguages, true);

// Keep search terms out of URLs, logs, permanent preferences and analytics.
// A single-use, same-tab handoff is consumed as soon as the next article opens.
const transferKey = "guilduo-docs-transfer-v1";
type Transfer = {
  until: number;
  path: string;
  query: string;
  group: string;
  top: number;
  tree: boolean;
  device?: typeof device;
};
function takeTransfer(): Transfer | undefined {
  try {
    const packed = sessionStorage.getItem(transferKey);
    sessionStorage.removeItem(transferKey);
    if (!packed) return;
    const data = JSON.parse(packed) as Transfer;
    if (
      data.path === location.pathname &&
      Date.now() <= data.until &&
      typeof data.query === "string" &&
      data.query.length <= 100 &&
      typeof data.group === "string" &&
      Number.isFinite(data.top)
    )
      return data;
  } catch {
    /* Navigation still works without storage. */
  }
}
const transfer = takeTransfer();
if (transfer?.device === "pc" || transfer?.device === "phone") {
  manualDevice = true;
  device = transfer.device;
}
const finder = one("#finder")!,
  directory = one<HTMLDetailsElement>("details.directory"),
  hero = finder.classList.contains("heroSearch");
const box = one<HTMLInputElement>("#docs-search")!,
  scope = one<HTMLSelectElement>("#scope")!;
const matches = one(".matches")!,
  results = one("#docs-search-results")!,
  status = one("#docs-search-status")!;
const mobileReturn = one<HTMLAnchorElement>(".mobileReturn"),
  menuToggle = one<HTMLAnchorElement>(".small-menu");
let returnFocus: HTMLElement | null = null,
  retainedTop = transfer?.top ?? 0,
  version = 0,
  composing = false;
let engine: Promise<ReturnType<typeof createSearch>> | undefined;
function index() {
  return (engine ??= fetch(`/docs/search-${lang.toLowerCase()}.json`, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
  })
    .then(async (r) => {
      if (!r.ok) throw new Error("Index unavailable");
      const value: unknown = await r.json();
      if (!validIndex(value, root)) throw new Error("Index format mismatch");
      return createSearch(value);
    })
    .catch((error: unknown) => {
      engine = undefined;
      throw error;
    }));
}
function inline(s: string, q: string) {
  const part = document.createDocumentFragment(),
    text = s.toLowerCase();
  const idx = q.trim() ? text.indexOf(q.trim().toLowerCase()) : -1;
  if (idx < 0) {
    part.append(s);
    return part;
  }
  const mark = document.createElement("mark");
  mark.textContent = s.slice(idx, idx + q.trim().length);
  part.append(s.slice(0, idx), mark, s.slice(idx + mark.textContent.length));
  return part;
}
function hit({ item, tool }: Match) {
  const a = document.createElement("a");
  a.href = item.path + (tool ? "#tool-" + tool : "");
  a.className = "hit";
  if (item.path === location.pathname) a.setAttribute("aria-current", "page");
  const badge = (
    one<SVGElement>("#group-" + item.group + " summary svg") ?? one<SVGElement>(".searchbox .ico")!
  ).cloneNode(true);
  const body = document.createElement("span"),
    title = document.createElement("b"),
    hint = document.createElement("small");
  title.append(inline(item.title, box.value));
  if (!tool && item.mobileLocation && item.mobileLocation !== item.location) {
    for (const [className, value] of [
      ["desktop-text", item.location],
      ["phone-text", item.mobileLocation],
    ]) {
      const route = document.createElement("span");
      route.className = className;
      route.append(inline(value, box.value));
      hint.append(route);
    }
  } else {
    hint.append(inline(tool ?? item.location, box.value));
  }
  body.append(title, hint);
  a.append(badge, body);
  return a;
}
function showEmpty(error = false) {
  const msg = document.createElement("div");
  msg.className = "empty";
  const strong = document.createElement("strong");
  strong.textContent = error ? u.failed : u.empty;
  const link = document.createElement("a");
  link.href = root + "#directory";
  link.textContent = u.all;
  msg.append(strong);
  if (error) {
    const retry = document.createElement("button");
    retry.textContent = u.retry;
    retry.onclick = () => {
      focus(box);
      void display();
    };
    msg.append(retry);
  } else msg.append(u.shorten);
  msg.append(link);
  results.replaceChildren(msg);
}
function refreshReturn() {
  const query = box.value.trim();
  for (const el of all<HTMLButtonElement>('[data-action="open-search"]')) {
    el.setAttribute("aria-expanded", String(!finder.hidden));
    const span = one("span", el);
    if (span) span.textContent = query || scope.value ? u.backResults : u.search;
  }
  if (!mobileReturn) return;
  mobileReturn.hidden = !query && !scope.value;
  one("span", mobileReturn)!.textContent = query ? u.matched.replace("{q}", () => query) : u.backResults;
}
let pendingResults: Promise<void> | undefined;
function display(y = 0) {
  const request = displayResults(y);
  pendingResults = request;
  void request.finally(() => {
    if (pendingResults === request) pendingResults = undefined;
  });
  return request;
}
async function displayResults(y: number) {
  const ticket = ++version,
    query = box.value.trim();
  action("clear")!.hidden = !box.value;
  refreshReturn();
  if (hero && !query && !scope.value) {
    matches.hidden = true;
    results.replaceChildren();
    status.textContent = "";
    return;
  }
  matches.hidden = false;
  const delayed = window.setTimeout(() => {
    if (ticket === version) status.textContent = u.loading;
  }, 150);
  try {
    const search = await index();
    if (ticket !== version) return;
    const rows = search(query, scope.value);
    status.textContent = strings("count", rows.length);
    if (!rows.length) {
      showEmpty();
      return;
    }
    results.replaceChildren(...rows.map(hit));
    results.scrollTop = y;
    if (!y && !hero) {
      const current = one(".hit[aria-current]", results);
      if (current && (ticket === 1 || query === transfer?.query) && current.offsetTop > results.clientHeight)
        results.scrollTop = Math.max(0, current.offsetTop - results.clientHeight * 0.45);
    }
  } catch {
    if (ticket === version) {
      status.textContent = u.failed;
      showEmpty(true);
    }
  } finally {
    clearTimeout(delayed);
  }
}
function expanded() {
  return hero ? !matches.hidden : !finder.hidden;
}
function mobileLayer() {
  const shown = !hero && narrow.matches && (directory?.open || !finder.hidden);
  doc.classList.toggle("layer", Boolean(shown));
  for (const el of all(".readerA main,.guide,.doc-footer")) el.inert = Boolean(shown);
  menuToggle?.setAttribute("aria-expanded", String(directory?.open && narrow.matches));
  if (!hero && narrow.matches && !finder.hidden)
    doc.style.setProperty("--pane", `${window.visualViewport?.height ?? innerHeight}px`);
  else doc.style.removeProperty("--pane");
}
function hideFinder(back = false) {
  if (hero) {
    if (back) focus(box);
    matches.hidden = true;
    return;
  }
  if (!finder.hidden) retainedTop = results.scrollTop;
  finder.hidden = true;
  if (directory) {
    directory.hidden = false;
    directory.open = !narrow.matches;
  }
  mobileLayer();
  refreshReturn();
  if (back)
    focus(
      returnFocus?.offsetWidth && returnFocus !== document.body && returnFocus !== doc
        ? returnFocus
        : one(narrow.matches ? ".narrow-find" : ".railSearch"),
    );
}
function openFinder(origin: HTMLElement | null = null, move = true) {
  closeMenus();
  if (!hero) {
    if (origin) returnFocus = origin;
    if (directory) {
      directory.hidden = true;
      directory.open = false;
    }
    finder.hidden = false;
    mobileLayer();
  } else if (move) box.scrollIntoView({ block: "center" });
  if (move) focus(box);
  void display(retainedTop);
}
function initSearch() {
  if (transfer) {
    box.value = transfer.query;
    scope.value = transfer.group;
  }
  if (directory) {
    directory.open = !narrow.matches;
    if (!transfer?.tree && (box.value || scope.value) && !narrow.matches) openFinder(null, false);
    else hideFinder();
  }
  if (hero) {
    matches.hidden = true;
    action("clear")!.hidden = !box.value;
  }
}
for (const el of all('[data-action="open-search"]'))
  el.addEventListener("click", () => {
    if (!hero && !finder.hidden && narrow.matches) hideFinder(true);
    else openFinder(el);
  });
action("to-tree")?.addEventListener("click", () => {
  hideFinder(true);
  if (narrow.matches && directory) {
    directory.open = true;
    mobileLayer();
    focus(one("summary", one(".tree")!));
  }
});
action("close-search")?.addEventListener("click", () => hideFinder(true));
action("clear")?.addEventListener("click", () => {
  box.value = "";
  focus(box);
  void display();
});
mobileReturn?.addEventListener("click", (ev) => {
  ev.preventDefault();
  openFinder(mobileReturn);
});
menuToggle?.addEventListener("click", (ev) => {
  ev.preventDefault();
  if (!directory) return;
  if (!finder.hidden) hideFinder();
  directory.open = !directory.open;
  mobileLayer();
  if (directory.open) focus(one("summary", one(".tree")!));
  else focus(menuToggle);
});
for (const el of all("[data-query]"))
  el.addEventListener("click", () => {
    box.value = el.dataset.query!;
    scope.value = "";
    focus(box);
    void display();
  });
box.addEventListener("compositionstart", () => {
  composing = true;
});
box.addEventListener("compositionend", () => {
  composing = false;
  void display();
});
box.addEventListener("input", () => {
  if (!composing) {
    retainedTop = 0;
    void display();
  }
});
function reopenSearch() {
  if (hero && matches.hidden && (box.value || scope.value)) void display();
}
box.addEventListener("focus", reopenSearch);
box.addEventListener("click", reopenSearch);
if (hero)
  finder.addEventListener("focusout", (event) => {
    // Touch WebKit temporarily focuses the main landmark between mousedown
    // and click. Removing results then would move the target under the finger.
    const next = event.relatedTarget;
    if (next instanceof HTMLElement && next.tabIndex >= 0 && !finder.contains(next)) hideFinder();
  });
scope.addEventListener("change", () => {
  retainedTop = 0;
  void display();
});
window.visualViewport?.addEventListener("resize", mobileLayer);
narrow.addEventListener("change", () => {
  if (!directory) return;
  if (narrow.matches) hideFinder();
  else if ((box.value || scope.value) && mobileReturn && !mobileReturn.hidden) openFinder(null, false);
  else hideFinder();
});
document.addEventListener("click", (ev) => {
  const el = ev.target;
  if (!(el instanceof Element)) return;
  if (!el.closest(".pop")) closeMenus();
  if (hero && !el.closest(".welcome")) hideFinder();
  if (!hero && narrow.matches && !el.closest(".top,.leftRail,.mobileReturn")) {
    if (directory?.open || !finder.hidden) hideFinder();
  }
  const a = el.closest("a");
  if (
    !a ||
    ev.defaultPrevented ||
    ev.ctrlKey ||
    ev.metaKey ||
    ev.shiftKey ||
    ev.altKey ||
    a.target ||
    a.origin !== location.origin ||
    !a.pathname.startsWith(root)
  )
    return;
  if (a.pathname === location.pathname && a.hash) {
    if (!hero && narrow.matches) hideFinder();
    return;
  }
  if (a.hasAttribute("data-language-switch")) return;
  const state: Transfer = {
    path: a.pathname,
    until: Date.now() + 30000,
    query: box.value.trim(),
    group: scope.value,
    tree: !hero && Boolean(finder.hidden),
    top: expanded() ? results.scrollTop : retainedTop,
    device: manualDevice ? device : undefined,
  };
  if (!state.query && !state.group && !state.device) return;
  try {
    sessionStorage.setItem(transferKey, JSON.stringify(state));
  } catch {
    /* ordinary navigation */
  }
});
document.addEventListener("keydown", (ev) => {
  if (ev.isComposing || composing || ev.keyCode === 229 || one("dialog[open]")) return;
  const target = ev.target instanceof HTMLElement ? ev.target : null;
  const edit = target?.closest("input,textarea,select,[contenteditable=true]");
  const key = ev.key;
  if (
    (key === "/" && !edit && !ev.metaKey && !ev.ctrlKey && !ev.altKey) ||
    ((ev.metaKey || ev.ctrlKey) && key.toLowerCase() === "k")
  ) {
    ev.preventDefault();
    if (!expanded() || hero) openFinder(target);
    else focus(box);
    return;
  }
  if (key === "Escape") {
    const pop = one<HTMLDetailsElement>(".pop[open]");
    if (pop) {
      pop.open = false;
      focus(one("summary", pop));
      return;
    }
    if (expanded() && (finder.contains(target) || narrow.matches || hero)) {
      ev.preventDefault();
      if (!hero && narrow.matches) {
        hideFinder(true);
        return;
      }
      if (!hero && (box.value || scope.value)) {
        box.value = "";
        scope.value = "";
        focus(box);
        void display();
      } else hideFinder(true);
      return;
    }
    if (narrow.matches && directory?.open) {
      directory.open = false;
      mobileLayer();
      focus(menuToggle);
    }
  }
  if (target === box && ["ArrowDown", "ArrowUp", "Enter"].includes(key)) {
    if (hero && !expanded() && box.value.trim()) void display();
    if (pendingResults && expanded()) {
      const ticket = version;
      ev.preventDefault();
      void pendingResults.then(() => {
        if (ticket !== version || !expanded() || document.activeElement !== box) return;
        const hits = all<HTMLAnchorElement>("a.hit", results);
        const item = key === "ArrowUp" ? hits.at(-1) : hits[0];
        if (key === "Enter") item?.click();
        else if (item) {
          focus(item);
          item.scrollIntoView({ block: "nearest" });
        }
      });
      return;
    }
  }
  if (!expanded() || !target || !finder.contains(target) || target === scope) return;
  const links = all<HTMLAnchorElement>("a.hit", results),
    i = links.findIndex((el) => el === target);
  if (key === "Enter" && target === box && links[0]) {
    ev.preventDefault();
    links[0].click();
  }
  if ((key === "ArrowDown" || key === "ArrowUp") && (i >= 0 || target === box)) {
    ev.preventDefault();
    const next = i === -1 && key === "ArrowUp" ? links.length - 1 : i + (key === "ArrowDown" ? 1 : -1);
    const item = links[next] || box;
    focus(item);
    item.scrollIntoView({ block: "nearest" });
  }
});

const reader = one(".readerA");
const examples = all<HTMLDetailsElement>("details.example");
const figures = examples.map((el) => one<HTMLElement>("figure", el)!);
const holder = one("#example-holder");
const steps = all<HTMLElement>(".doc-section");
const illustratedSteps = figures.map((f) => document.getElementById(f.dataset.example!)!);
const zoom = one<HTMLDialogElement>(".doc-zoom")!,
  image = one<HTMLImageElement>("img", zoom)!;
let shown = 0;
let scrollFrame = 0;
let chosenY: number | undefined;
function updatePictures() {
  doc.dataset.deviceMode = device;
  for (const b of all<HTMLButtonElement>("button[data-device]")) setState(b, b.dataset.device === device);
  const mobile = device === "phone";
  const index = (mobile ? 2 : 0) + (doc.dataset.theme === "light" ? 1 : 0);
  for (const fig of figures) {
    const anchor = one<HTMLAnchorElement>(".capture", fig)!;
    const picture = one<HTMLImageElement>("img", anchor)!;
    const [src, x, y, viewW, viewH] = (
      JSON.parse(anchor.dataset.frames!) as [string, number, number, number, number][]
    )[index];
    // Show the part of the real screen containing the active control. The link
    // always opens the full, unaltered image at its original resolution.
    const w = mobile ? 390 : 1440,
      h = mobile ? 844 : 900;
    anchor.style.aspectRatio = viewW + " / " + viewH;
    const offset = (point: number, span: number, max: number) =>
      Math.min(max - span, Math.max(0, Math.round(point - span / 2)));
    anchor.style.setProperty("--photo-width", (100 * w) / viewW + "%");
    anchor.style.setProperty("--photo-x", (-100 * offset(x, viewW, w)) / viewW + "%");
    anchor.style.setProperty("--photo-y", (-100 * offset(y, viewH, h)) / viewH + "%");
    anchor.classList.add("cropped");
    anchor.href = src;
    one("source", anchor)?.remove();
    picture.width = w;
    picture.height = h;
    if (picture.getAttribute("src") !== src) picture.src = src;
    picture.onerror = () => {
      one("figcaption", fig)!.textContent = u.missingImage;
    };
    picture.onload = () => {
      if (one("figcaption", fig)?.textContent === u.missingImage) one("figcaption", fig)!.textContent = u.sample;
    };
  }
}
for (const b of all<HTMLButtonElement>("button[data-device]"))
  b.addEventListener("click", () => {
    manualDevice = true;
    device = b.dataset.device === "pc" ? "pc" : "phone";
    updatePictures();
  });
phone.addEventListener("change", () => {
  if (!manualDevice) {
    device = phone.matches ? "phone" : "pc";
    updatePictures();
  }
});
for (const anchor of all<HTMLAnchorElement>(".capture")) {
  anchor.setAttribute("aria-haspopup", "dialog");
  anchor.addEventListener("click", (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || !zoom.showModal) return;
    event.preventDefault();
    image.src = anchor.href;
    image.alt = one<HTMLImageElement>("img", anchor)!.alt;
    zoom.showModal();
  });
}
zoom.addEventListener("click", (ev) => {
  if (ev.target === zoom) zoom.close();
});
zoom.addEventListener("close", () => {
  if (!zoom.open) {
    zoom.classList.remove("zoomed");
    image.removeAttribute("src");
  }
});
image.addEventListener("click", () => zoom.classList.toggle("zoomed"));
function rail() {
  return !!holder && !compact.matches && !reader?.classList.contains("text-only");
}
function markSection(id: string) {
  for (const el of all("[data-ref]")) {
    if (el.dataset.ref === id) el.setAttribute("aria-current", "location");
    else el.removeAttribute("aria-current");
  }
  for (const el of steps) el.classList.toggle("current", el.id === id);
  for (const el of all("button[data-pick]")) setState(el, el.dataset.pick === id);
}
function pick(index: number, move = false) {
  const fig = figures[index];
  if (!fig) return;
  const trigger = document.activeElement;
  shown = index;
  if (rail()) {
    if (holder!.firstElementChild !== fig) holder!.replaceChildren(fig);
    one("#position")!.textContent = `${index + 1} / ${figures.length}`;
    action("prev")!.disabled = index === 0;
    action("next")!.disabled = index === figures.length - 1;
  } else if (move) examples[index].open = true;
  const section = illustratedSteps[index];
  markSection(section.id);
  if (move) {
    // Native scrolling can clamp near the page end. Keep the user's choice
    // through the resulting scroll event, even if a previous step is still visible.
    section.scrollIntoView({ block: rail() ? "start" : "nearest", behavior: "instant" });
    chosenY = window.scrollY;
    if (trigger instanceof HTMLButtonElement && trigger.disabled) focus(action(index === 0 ? "next" : "prev"));
  }
}
function placeExamples() {
  if (!holder) return;
  if (rail()) {
    examples.forEach((el) => {
      el.open = false;
    });
    pick(shown);
  } else {
    figures.forEach((fig, i) => {
      examples[i].append(fig);
      examples[i].open = i === shown;
    });
  }
}
compact.addEventListener("change", placeExamples);
action("prev")?.addEventListener("click", () => pick(shown - 1, true));
action("next")?.addEventListener("click", () => pick(shown + 1, true));
action("examples")?.addEventListener("click", () => {
  const hidden = reader!.classList.toggle("text-only");
  const el = action("examples")!;
  setState(el, !hidden);
  one("span", el)!.textContent = hidden ? u.showExamples : u.hideExamples;
  placeExamples();
});
examples.forEach((el, i) =>
  el.addEventListener("toggle", () => {
    if (el.open && compact.matches) {
      if (el.contains(document.activeElement))
        requestAnimationFrame(() => {
          const row = el.closest("section")!,
            r = row.getBoundingClientRect();
          if (r.top < 68 || r.bottom > innerHeight)
            row.scrollIntoView({ block: r.height > innerHeight - 88 ? "nearest" : "start", behavior: "instant" });
        });
      shown = i;
      markSection(illustratedSteps[i].id);
      for (const item of examples) if (item !== el) item.open = false;
    }
  }),
);
for (const btn of all<HTMLButtonElement>("[data-pick]"))
  btn.addEventListener("click", () =>
    pick(
      illustratedSteps.findIndex((s) => s.id === btn.dataset.pick),
      true,
    ),
  );
function stepHash() {
  if (!location.hash) return;
  const id = location.hash.slice(1);
  const el = document.getElementById(id);
  if (!el) return;
  if (el instanceof HTMLDetailsElement) el.open = true;
  const step = illustratedSteps.indexOf(el);
  if (step >= 0) pick(step, true);
  if (steps.includes(el)) markSection(id);
  if (id.startsWith("tool-")) {
    el.scrollIntoView({ block: "center" });
    el.setAttribute("tabindex", "-1");
    focus(el);
  }
}
for (const el of all<HTMLAnchorElement>("[data-ref],.local-toc a,.anchor"))
  el.addEventListener("click", () => {
    const step = illustratedSteps.findIndex((s) => s.id === el.hash.slice(1));
    if (step >= 0) pick(step);
  });
window.addEventListener("hashchange", stepHash);
window.addEventListener(
  "scroll",
  () => {
    if (compact.matches || scrollFrame || !steps.length) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = 0;
      if (chosenY === window.scrollY || zoom.open || holder?.contains(document.activeElement)) return;
      chosenY = undefined;
      const position = Math.min(innerHeight * 0.25, 210);
      const section = steps.filter((s) => s.getBoundingClientRect().top <= position).at(-1) ?? steps[0];
      if (!section || one(".doc-section.current") === section) return;
      const index = illustratedSteps.indexOf(section);
      if (rail() && index !== -1) pick(index);
      else markSection(section.id);
    });
  },
  { passive: true },
);
// Each shell command has its own copy target. A JSON example stays intact.
// Without JS the static, selectable source block remains in reading order.
for (const block of all(".doc-code")) {
  const buttons = all<HTMLButtonElement>("button[data-line]", block);
  if (!buttons.length) continue;
  const lines = one("code", block)!.textContent!.split("\n");
  block.replaceChildren(
    ...buttons.map((button) => {
      const row = document.createElement("div"),
        code = document.createElement("code");
      row.className = "command";
      code.textContent = lines[Number(button.dataset.line)];
      button.setAttribute("aria-label", button.textContent!.trim() + " · " + code.textContent);
      delete button.dataset.line;
      row.append(code, button);
      return row;
    }),
  );
}
for (const b of all<HTMLButtonElement>("[data-copy]")) {
  b.addEventListener("click", async () => {
    try {
      const code = one("code", b.parentElement!)!.textContent!;
      await navigator.clipboard.writeText(code);
      say(u.copied);
    } catch {
      say(u.copyError);
    }
  });
}
const tools = one<HTMLInputElement>("#tool-find");
tools?.addEventListener("input", () => {
  const q = normalize(tools.value);
  let count = 0;
  for (const row of all<HTMLTableRowElement>("tr[id^=tool-]")) {
    row.hidden = !normalize(row.cells[0].textContent || "").includes(q);
    if (!row.hidden) count++;
  }
  one("span", tools.parentElement!)!.textContent = count ? strings("count", count) : u.empty;
});
window.addEventListener("pageshow", (event) => {
  if (event.persisted) {
    closeMenus();
    mobileLayer();
    syncLanguages();
  }
});
doc.classList.add("enhanced");
initSearch();
updateTheme();
placeExamples();
stepHash();
if (steps[0] && !location.hash) markSection(steps[0].id);
if (!narrow.matches && !finder.hidden && !hero) refreshReturn();
else if (directory?.open) {
  const selected = one(".tree [aria-current]");
  const sidebar = one(".leftRail")!;
  if (selected && selected.getBoundingClientRect().bottom > innerHeight - 30)
    sidebar.scrollTop = selected.getBoundingClientRect().top - innerHeight * 0.4;
}
