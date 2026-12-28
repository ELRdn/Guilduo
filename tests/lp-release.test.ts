import { strict as assert } from "node:assert";
import { readFileSync, statSync } from "node:fs";
import test from "node:test";
import { locales, landingPath, sourcePath, views } from "../lp/locales.ts";
import { docsPath, locales as docsLocales } from "../public-docs/catalog.ts";
import { renderLanding } from "../lp/render.ts";
import { resolvePublicUrl } from "../lp/config.ts";
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const ja = read("lp/index.html"), en = read("lp/en/index.html");

test("official LP documents preserve public canonical and language URLs", () => {
  for (const [html, lang, path] of [[ja, "ja", "/"], [en, "en", "/lp/en/"]]) {
    assert.ok(html.includes(`<html lang="${lang}"`));
    assert.ok(html.includes(`name="guilduo:canonical-path" content="${path}"`));
    assert.ok(html.includes(`rel="canonical" href="__GUILDUO_PUBLIC_ORIGIN__${path}"`));
    assert.ok(html.includes(`property="og:url" content="__GUILDUO_PUBLIC_ORIGIN__${path}"`));
    assert.ok(html.includes(`name="twitter:url" content="__GUILDUO_PUBLIC_ORIGIN__${path}"`));
    assert.match(html, /hreflang="ja" href="__GUILDUO_PUBLIC_ORIGIN__\/"/);
    assert.match(html, /hreflang="en" href="__GUILDUO_PUBLIC_ORIGIN__\/lp\/en\/"/);
    assert.match(html, /hreflang="x-default" href="__GUILDUO_PUBLIC_ORIGIN__\/"/);
    assert.doesNotMatch(html, /class="edition"|name="robots" content="noindex/);
  }
  assert.match(ja, /class="lang-switch"[^]*?<a href="\/lp\/en\/" lang="en"/);
  assert.match(en, /class="lang-switch"[^]*?<a href="\/" lang="ja"/);
  assert.match(ja, /<a class="wordmark" href="\/"/);
});
test("Web App metadata and host routing stay separate from the LP", () => {
  for (const file of ["index.html", "interaction-lab/index.html", "interaction-lab/relay-forge/index.html", "interaction-lab/all-for-adhd/index.html"]) assert.match(read(file), /__GUILDUO_WEB_APP_ORIGIN__\//);
  assert.match(read("vite.config.ts"), /PUBLIC_SITE_URL/);
  assert.match(read("site-routing.ts"), /LP_ENTRY_PATH = "\/lp\/"/);
  assert.match(read("site-routing.ts"), /RELAY_FORGE_ENTRY_PATH = "\/next\/relay-forge\/"/);
  assert.match(read("site-routing.ts"), /WEB_APP_ENTRY_PATH = "\/next\/all-for-adhd\/"/);
});
test("localized pages use one checked template and stay visible without JavaScript", () => {
  assert.equal(locales.length, 10);
  assert.equal(new Set(locales.map(landingPath)).size, locales.length);
  for (const lang of locales) {
    const html = read(sourcePath(lang)).replaceAll("\r\n", "\n");
    assert.equal(html, renderLanding(lang), "Regenerate the LP with node --import tsx tools/generate-lp.mts: " + lang);
    assert.ok(html.includes(`<html lang="${lang}">`));
    assert.ok(html.includes(`rel="canonical" href="__GUILDUO_PUBLIC_ORIGIN__${landingPath(lang)}"`));
    assert.equal((html.match(/<link rel="alternate"/g) ?? []).length, locales.length + 1);
    for (const target of locales) {
      assert.ok(html.includes(`hreflang="${target}" href="__GUILDUO_PUBLIC_ORIGIN__${landingPath(target)}"`));
      assert.ok(html.includes(`<a href="${landingPath(target)}" lang="${target}"`));
    }
    const docs = docsPath(lang, "");
    assert.ok(docsLocales.includes(lang));
    const links = [...html.matchAll(/href="(\/docs\/[^"]*)"/g)].map(m => m[1]);
    assert.ok(links.length >= 10);
    for (const path of links) {
      const slug = path.split("/").filter(Boolean).at(-1)!;
      assert.ok(path === docs || path === docsPath(lang, slug), path);
    }
    assert.ok(html.includes(`href="${docs}mcp-connection/"`));
    assert.ok(html.includes(`href="${docs}"`));
    assert.ok(html.includes(`href="https://app.guilduo.com/?demo=1&amp;lang=${lang}"`));
    assert.ok(html.includes('data-join-cta href="https://app.guilduo.com/"'));
    assert.ok(html.includes("https://mcp.guilduo.com/mcp"));
    assert.doesNotMatch(html, /data-deferred-src|Hironao|hironao|workers\.dev|\/next\/|\/interaction-lab\/|noindex/);
    assert.equal((html.match(/<h1\b/g) ?? []).length, 1);
    assert.match(html, /<section id="intro"[^>]*><div id="experience"/, "incoming links open the team activity");
    assert.ok(html.includes('id="guild"'), "legacy team anchor");
    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
    assert.equal(new Set(ids).size, ids.length, "unique ids");
    for (const [, hash] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(hash), hash);
    for (const id of views) {
      assert.ok(html.includes(`aria-controls="view-${id}"`));
      for (const suffix of ["", "-phone"]) {
        const url = "/assets/lp/focus/" + lang + "-" + id + suffix + ".webp";
        assert.ok(html.includes(url));
        assert.ok(statSync(new URL(".." + url, import.meta.url)).size > 0);
      }
    }
  }
});
test("team LP uses the real demo and keeps legacy comparisons separate", () => {
  assert.match(ja, /いつものAIたちと、<\/span><span>ひとつの<em>チーム<\/em>に。/);
  assert.match(ja, /AIの伝言係から、<\/span><span>チームの編集長へ。/);
  assert.match(ja, /次は、あなたの<\/span><span>AIチームを。/);
  assert.match(ja, /変更は保存されません/);
  assert.match(ja, /AIは自動で起動しません/);
  assert.match(en, /doesn’t connect to real agents or save your changes/);
  assert.match(en, /Recording your reply and completing the original task are separate steps/);
  assert.doesNotMatch(read("lp/main.ts"), /lpv3|requestAnimationFrame/);
  assert.match(read("lp/main.ts"), /mountLpMeasurement/);
  assert.match(read("lp/main.ts"), /public-measurement/);
  assert.match(read("lp/styles.css"), /prefers-reduced-motion: no-preference/);
  // The approved moving logo strip fades only the clipping edges, never the text or background.
  const styles = read("lp/styles.css");
  assert.doesNotMatch(styles, /scroll-snap-type|radial-gradient|text-shadow/);
  for (const rule of styles.split("}").filter(rule => rule.includes("linear-gradient"))) {
    assert.match(rule, /\.moving \.stream\s*\{\s*mask-image:\s*linear-gradient/);
  }
  assert.match(read("lpv3/main.ts"), /import "\.\/experience"/);
  assert.match(read("lpv2-1/main.ts"), /import "\.\.\/lpv2\/main"/);
  // The archived demo still demonstrates MCP calls from the public contract.
  const contract=JSON.parse(read("api/mcp-tools.json"));
  const tools=new Set((Array.isArray(contract)?contract:contract.tools).map((tool: { name: string }) => tool.name));
  for (const [, name] of read("lpv3/experience.ts").matchAll(/tool: "([a-z_]+)"/g)) assert.ok(tools.has(name), name);
});
test("official branding uses existing approved delivery assets", () => {
  for(const asset of ["assets/brand/guilduo-mark-gold.svg","assets/brand/og-guilduo.png","assets/icons/favicon-48.png","assets/icons/apple-touch-icon-180.png"]) assert.ok(statSync(new URL(`../${asset}`,import.meta.url)).size>0);
  for(const html of [ja,en]) {
    assert.match(html,/property="og:image" content="__GUILDUO_PUBLIC_ORIGIN__\/assets\/brand\/og-guilduo.png"/);
    assert.match(html,/rel="apple-touch-icon"/);assert.match(html,/assets\/brand\/guilduo-mark-gold.svg/);
  }
});
test("MCP facts come from the shared contract", () => {
  const contract=JSON.parse(read("api/mcp-tools.json")) as {tools: unknown[]};assert.ok(contract.tools.length>0);
  assert.match(read("lpv2/main.ts"),/import contract from "\.\.\/api\/mcp-tools.json"/);
  assert.match(read("lpv2/main.ts"),/contract.tools.length/);
  assert.match(ja, /data-tool-count>__GUILDUO_MCP_COUNT__/);
  assert.match(read("vite.config.ts"), /String\(contract.tools.length\)/);
});
test("public CTA URL policy allows only same-origin or HTTPS", () => {
  const href="https://guilduo.example/lp/",origin="https://guilduo.example";
  assert.equal(resolvePublicUrl("/next/",href,origin),"https://guilduo.example/next/");
  assert.equal(resolvePublicUrl("https://github.com/example/repo",href,origin),"https://github.com/example/repo");
  for(const unsafe of ["http://other.example/","javascript:alert(1)",""])assert.equal(resolvePublicUrl(unsafe,href,origin),null);
});
test("comparison routes remain available with noindex", () => {
  for(const dir of ["lpv2","lpv2-1","lpv3"])for(const lang of ["","en/"])assert.match(read(`${dir}/${lang}index.html`),/name="robots" content="noindex,follow"/);
  assert.ok(read("vite.config.ts").includes("resolve(root, sourcePath(lang))"));
  assert.match(read("vite.config.ts"),/landingV21En: resolve\(root, "lpv2-1\/en\/index.html"\)/);
});
test("motion preserves palette and accessible off switch", () => {
  const css=read("lpv2/styles.css")+read("lpv2-1/styles.css")+read("lpv3/styles.css");
  assert.doesNotMatch(css,/linear-gradient|radial-gradient|backdrop-filter|filter:\s*blur|text-shadow/i);
  assert.match(css,/prefers-reduced-motion: reduce/);assert.match(css,/data-motion="off"/);
  assert.doesNotMatch(ja+en,/data-motion-toggle/);assert.doesNotMatch(ja+en,/WebGL|canvas id=/i);
});

test("both editorial paths, the bookshop and local client artwork are localized in every build", () => {
  const headings = new Set<string>();
  const letters = new Set<string>();
  for (const lang of locales) {
    const html = read(sourcePath(lang));
    const copy = JSON.parse(read("lp/copy/" + lang + ".json"));
    const { team, bookshop } = copy;
    assert.match(html, /<a class="btn primary" href="#intro">/);
    assert.equal((html.match(/data-vote="/g) ?? []).length, 2);
    assert.equal((html.match(/data-client="/g) ?? []).length, 11);
    assert.equal((html.match(/<sup aria-hidden="true">/g) ?? []).length, 6);
    assert.ok(html.includes('class="storefront is-night"'));
    assert.ok(html.includes('data-day-src="/assets/lp/team/street-flat.webp"'));
    assert.ok(!html.includes(' src="/assets/lp/team/street-flat.webp"'));
    assert.ok(statSync(new URL("../assets/lp/team/street-flat.webp", import.meta.url)).size > 0);
    assert.ok(html.includes('class="candidate-note"'));
    assert.ok(html.includes('id="shared-reason"'));
    assert.ok(html.includes('<noscript><p>' + team.noScript));
    assert.equal(new Set(team.choices.map((c: { text: string }) => c.text)).size, 2);
    assert.notEqual(bookshop.day, bookshop.night);
    headings.add(team.headline.join(" "));
    for (const [i, choice] of team.choices.entries()) {
      const mark = 'data-vote="' + i + '"';
      const markup = html.slice(html.indexOf(mark), html.indexOf("</button>", html.indexOf(mark)));
      assert.ok(markup.includes(">" + choice.text));
      for (const attr of ["reply", "letter", "reason", "outcome"]) {
        assert.ok(markup.includes('data-' + attr + '="' + choice[attr] + '"'), lang + " " + attr);
        assert.notEqual(choice[attr], team.choices[1-i][attr]);
      }
      letters.add(choice.letter);
    }
    for (const [, file] of html.matchAll(/src="(\/assets\/lp\/(?:team|clients)\/[^"]+)"/g)) {
      assert.ok(statSync(new URL(".." + file, import.meta.url)).size > 0, file);
    }
    const controls = [...html.matchAll(/<a [^>]*data-demo[^>]*>/g)];
    assert.equal(controls.length, 3);
    for (const [link] of controls) {
      assert.ok(link.includes('?demo=1&amp;lang=' + lang + '"'));
      assert.ok(!link.includes("data-join-cta"));
    }
    assert.equal((html.match(/aria-current="page"/g) ?? []).length, 1);
    assert.ok(html.includes('lang="' + lang + '" hreflang="' + lang + '" aria-current="page"'));
    if (lang !== "ja") assert.doesNotMatch(html, /[ぁ-ゖァ-ヺ]/u);
  }
  assert.equal(letters.size, locales.length * 2);
  assert.equal(headings.size, locales.length);
  assert.doesNotMatch(read("lp/main.ts"), /\.innerHTML|localStorage|sessionStorage/);
  assert.ok(read("vite.config.ts").includes('"assets/lp/clients"'));
});
