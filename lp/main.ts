import "../public-measurement.ts";
import { mountLpMeasurement } from "../launch-analytics-client.ts";

const menus = document.querySelectorAll<HTMLDetailsElement>(".site-nav details");
function dismiss(except?: HTMLDetailsElement) {
  for (const menu of menus) if (menu !== except) menu.open = false;
}
for (const menu of menus) {
  menu.addEventListener("toggle", () => { if (menu.open) dismiss(menu); });
  menu.addEventListener("keydown", event => {
    if (event.key === "Escape" && menu.open) {
      menu.open = false;
      menu.querySelector("summary")?.focus();
    }
  });
}
document.addEventListener("click", event => {
  if (!(event.target instanceof Element)) return;
  if (event.target.closest("a") || !event.target.closest(".site-nav details")) dismiss();
});
document.addEventListener("focusin", event => {
  if (event.target instanceof Element) dismiss(event.target.closest<HTMLDetailsElement>(".site-nav details") ?? undefined);
});

// The public host rewrites / to /lp/. On local Vite servers / is the separate app shell.
if (["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)) {
  document.querySelectorAll<HTMLAnchorElement>('a[href="/"]').forEach(a => { a.href = "/lp/"; });
}

const header = document.querySelector("header")!;
const showDivider = () => { header.classList.toggle("shadow", window.scrollY > 5); };
showDivider();
window.addEventListener("scroll", showDivider, { passive: true });

const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
function selectView(active: HTMLButtonElement, requested = true) {
  for (const tab of tabs) {
    const selected = tab === active;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
    const panel = document.getElementById(tab.getAttribute("aria-controls")!)!;
    // An explicitly requested view should not wait for a lazy-load threshold.
    if (selected && requested) panel.querySelector("img")!.loading = "eager";
    panel.hidden = !selected;
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", tab.id);
  }
}
tabs.forEach((tab, i) => {
  tab.addEventListener("click", () => selectView(tab));
  tab.addEventListener("keydown", event => {
    const index = new Map([
      ["Home", 0], ["End", tabs.length - 1],
      ["ArrowLeft", (i + tabs.length - 1) % tabs.length], ["ArrowRight", (i + 1) % tabs.length],
    ]).get(event.key);
    if (index === undefined) return;
    event.preventDefault();
    selectView(tabs[index]);
    tabs[index].focus();
  });
});
selectView(tabs[0], false);
document.querySelector<HTMLElement>(".tabs")!.hidden = false;

const viewer = document.querySelector<HTMLDialogElement>(".viewer")!;
if (typeof viewer.showModal === "function") {
  const enlarge = viewer.querySelector<HTMLButtonElement>("[data-enlarge]")!;
  const viewport = viewer.querySelector<HTMLElement>(".viewer-scroll")!;
  const setZoom = (zoom: boolean) => {
    enlarge.setAttribute("aria-pressed", String(zoom));
    viewport.classList.toggle("zoomed", zoom);
    viewport.scrollTo(0, 0);
  };
  for (const anchor of document.querySelectorAll<HTMLAnchorElement>("[data-zoom]")) {
    anchor.addEventListener("click", event => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      // Keep the responsive sources even when opened before the preview has loaded.
      const picture = anchor.querySelector("picture")!.cloneNode(true) as HTMLPictureElement;
      picture.querySelector("img")!.loading = "eager";
      viewport.replaceChildren(picture);
      viewer.showModal();
      setZoom(false);
    });
  }
  enlarge.addEventListener("click", () => setZoom(!viewport.classList.contains("zoomed")));
  viewport.addEventListener("click", event => { if (event.target instanceof HTMLImageElement) enlarge.click(); });
  viewer.querySelector("[data-close]")!.addEventListener("click", () => viewer.close());
  viewer.addEventListener("click", event => {
    if (event.target === viewer || event.target === viewport) viewer.close();
  });
}

const copyButton = document.querySelector<HTMLButtonElement>("[data-copy]")!;
const code = document.querySelector<HTMLElement>(".endpoint code")!;
const feedback = document.querySelector<HTMLElement>('.endpoint [role="status"]')!;
let feedbackTimer: number;
copyButton.hidden = false;
copyButton.addEventListener("click", async () => {
  window.clearTimeout(feedbackTimer);
  try {
    await navigator.clipboard.writeText(code.textContent || "");
    feedback.textContent = feedback.dataset.success!;
    feedbackTimer = window.setTimeout(() => { feedback.textContent = ""; }, 3000);
  } catch {
    code.focus();
    const range = document.createRange();
    range.selectNodeContents(code);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    feedback.textContent = feedback.dataset.error!;
  }
});

mountLpMeasurement();

// Only the active document owns these drafts. Never put the text in URLs, storage or analytics.
function mountTeam() {
  const options = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-vote]"));
  const drafts = options.map(button => button.dataset.reason!);
  const result = document.querySelector<HTMLElement>("#result")!;
  const reply = result.querySelector<HTMLElement>("div")!;
  const follow = document.querySelector<HTMLElement>("#follow")!;
  const letter = follow.querySelector<HTMLDetailsElement>(".thanks")!;
  const editor = document.querySelector<HTMLElement>("#reason-editor")!;
  const reason = editor.querySelector("textarea")!;
  const preview = document.querySelector<HTMLButtonElement>(".preview")!;
  const example = document.querySelector<HTMLElement>("#preview")!;
  const excerpt = document.querySelector<HTMLElement>("#shared-reason")!;
  const nextStep = document.querySelector<HTMLElement>("#outcome")!;
  const desk = document.querySelector<HTMLElement>(".desk")!;
  let selected = -1;

  // The suggested next step only describes the sample rationale, not arbitrary user input.
  function updateExcerpt() {
    const sample = options[Math.max(selected, 0)].dataset.reason!;
    const text = selected < 0 ? sample : reason.value.trim();
    excerpt.textContent = text;
    excerpt.hidden = !text;
    nextStep.hidden = text !== sample;
  }

  function showExample(open: boolean) {
    example.hidden = !open;
    preview.setAttribute("aria-expanded", String(open));
    preview.querySelector("span")!.textContent = open ? preview.dataset.hide! : preview.dataset.show!;
  }

  function select(index: number) {
    selected = index;
    const current = options[Math.max(index, 0)];
    const { reply: response, letter: text, outcome, reason: initialReason } = current.dataset;
    const chosen = index >= 0;
    options.forEach((button, i) => button.setAttribute("aria-pressed", String(i === index)));
    showExample(false);
    letter.open = false;
    letter.querySelector("blockquote")!.textContent = chosen ? text! : "";
    document.querySelector("#decision")!.textContent = current.textContent;
    document.querySelector("#shared-decision")!.textContent = current.textContent;
    nextStep.textContent = outcome!;
    const why = document.querySelector<HTMLElement>("#why")!;
    why.textContent = initialReason!;
    why.hidden = chosen;
    editor.hidden = !chosen;
    reason.value = chosen ? drafts[index] : "";
    updateExcerpt();
    follow.hidden = !chosen;
    reply.hidden = !chosen;
    reply.querySelector("p")!.textContent = chosen ? response! : "";
    result.classList.toggle("pop", chosen);
    if (!chosen) {
      options[0].focus({ preventScroll: true });
      document.querySelector("#vote")!.scrollIntoView({ block: "nearest" });
    } else if (follow.getBoundingClientRect().bottom > innerHeight - 16) {
      if (desk.offsetHeight + header.offsetHeight + 35 < innerHeight) desk.scrollIntoView({ block: "start" });
      else follow.scrollIntoView({ block: "end" });
    }
  }

  options.forEach((button, i) => {
    button.disabled = false;
    button.addEventListener("click", () => select(i));
  });
  follow.querySelector(".reset")!.addEventListener("click", () => select(-1));
  letter.addEventListener("toggle", () => {
    if (letter.open && letter.getBoundingClientRect().bottom > innerHeight - 16) {
      follow.scrollIntoView({ block: "nearest" });
    }
  });
  reason.addEventListener("input", () => {
    if (selected >= 0) drafts[selected] = reason.value;
    updateExcerpt();
  });
  editor.querySelector("#restore")!.addEventListener("click", () => {
    if (selected < 0) return;
    reason.value = drafts[selected] = options[selected].dataset.reason!;
    updateExcerpt();
    reason.focus();
  });
  showExample(false);
  preview.hidden = false;
  preview.addEventListener("click", () => {
    showExample(example.hidden === true);
    if (!example.hidden && example.getBoundingClientRect().bottom > innerHeight - 16) {
      const available = innerHeight - header.offsetHeight - preview.offsetHeight - 24;
      if (example.offsetHeight <= available) example.scrollIntoView({ block: "nearest" });
      else preview.scrollIntoView({ block: "start" });
    }
  });
}

function mountClients() {
  const rail = document.querySelector<HTMLElement>(".partners")!;
  const button = rail.querySelector<HTMLButtonElement>(".list-toggle")!;
  const stream = rail.querySelector<HTMLElement>(".stream")!;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  let moving = !reduce.matches;
  // Keep one set of links in the tab sequence and the accessibility tree.
  for (const batch of rail.querySelectorAll(".batch")) {
    const mirror = batch.cloneNode(true) as HTMLElement;
    mirror.setAttribute("aria-hidden", "true");
    for (const a of mirror.querySelectorAll("a")) a.tabIndex = -1;
    batch.after(mirror, mirror.cloneNode(true));
  }
  function update() {
    rail.classList.toggle("moving", moving && !reduce.matches);
    button.hidden = reduce.matches;
    button.querySelector("span")!.textContent = moving ? button.dataset.show! : button.dataset.move!;
  }
  if ("IntersectionObserver" in window) {
    const gate = new IntersectionObserver(([entry]) => rail.classList.toggle("on-screen", entry.isIntersecting));
    gate.observe(stream);
  } else rail.classList.add("on-screen");

  button.addEventListener("click", () => {
    moving = !moving;
    update();
    const top = stream.getBoundingClientRect().top - header.offsetHeight - 12;
    const excess = button.getBoundingClientRect().bottom + 12 - innerHeight;
    if (top < 0 || excess > 0) window.scrollBy(0, Math.min(top, Math.max(excess, 0)));
  });
  rail.addEventListener("focusin", event => {
    const link = event.target instanceof Element && event.target.closest<HTMLAnchorElement>(".client");
    if (link && link.tabIndex === 0 && link.matches(":focus-visible") && moving) {
      moving = false;
      update();
      link.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  });
  reduce.addEventListener("change", () => { moving = !reduce.matches; update(); });
  update();
}

function mountBookshop() {
  const shop = document.querySelector<HTMLElement>("#bookshop")!;
  const toggle = shop.querySelector<HTMLButtonElement>("button")!;
  toggle.hidden = false;
  shop.classList.add("interactive");
  const status = shop.querySelector<HTMLElement>(".scene-status")!;
  const nightScene = shop.querySelector<HTMLImageElement>(".night")!;
  shop.addEventListener("click", async () => {
    if (toggle.getAttribute("aria-busy") === "true") return;
    if (!shop.querySelector(".day")) {
      // Keep the pixel scene visible until the first requested daytime image is ready.
      status.textContent = "";
      toggle.setAttribute("aria-busy", "true");
      const day = new Image(nightScene.width, nightScene.height);
      day.className = "day";
      day.alt = nightScene.alt;
      day.src = shop.dataset.daySrc!;
      status.before(day);
      try {
        await day.decode();
      } catch {
        day.remove();
        status.textContent = status.dataset.failed!;
        return;
      } finally {
        toggle.removeAttribute("aria-busy");
      }
    }
    shop.classList.add("changed");
    const night = shop.classList.toggle("is-night");
    toggle.querySelector("span")!.textContent = night ? toggle.dataset.day! : toggle.dataset.night!;
  });
}

mountTeam();
mountClients();
mountBookshop();
