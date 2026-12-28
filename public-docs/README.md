# Maintaining Guilduo Docs

The [public reader](https://guilduo.com/docs/) explains the shipped Focus screens. All ten editions ship together on the existing Appwrite Site. Each has one guide index and 55 task guides across nine groups. A visitor can read the full text, follow a section link, open a screenshot and change languages with JavaScript disabled.

| Edition | Path | Source |
| --- | --- | --- |
| 日本語 | `/docs/` | `locales/ja.json` |
| English | `/docs/en/` | `locales/en.json` |
| Español | `/docs/es/` | `locales/es.json` |
| Português (Brasil) | `/docs/pt-br/` | `locales/pt-BR.json` |
| Français | `/docs/fr/` | `locales/fr.json` |
| Deutsch | `/docs/de/` | `locales/de.json` |
| 한국어 | `/docs/ko/` | `locales/ko.json` |
| 简体中文 | `/docs/zh-hans/` | `locales/zh-Hans.json` |
| 繁體中文 | `/docs/zh-hant/` | `locales/zh-Hant.json` |
| Русский | `/docs/ru/` | `locales/ru.json` |

## Update a task guide

1. Reproduce the task on the shipped desktop and narrow layouts. Check component labels against the application dictionaries. Follow the public API contract for data changes, disclosures and permissions. Check the release status of an external integration before promising access. Resolve contradictory evidence before publishing instructions.
2. Start in `content.json`. Keep the page key, ordered section IDs, related keys and links stable. `index` is the guide home. Retain the links in `anchors.json` even if the explanation moves to a new guide. Link from the existing section to its replacement. Pin sources to a public commit containing the exact referenced paths. Keep private runbooks, internal hosts and credentials out of the published tree.
3. Write and try the Japanese instructions first. Give the reader a concrete starting point, an action, an observable result and a recovery path. Add `mobile` for an alternative path and `warning` for a consequential action. The renderer escapes text. Keep command samples in the shared section definition, using only the permitted sample variables. The MCP directory reads top-level required fields from `api/mcp-tools.json`.
4. Translate the same article, labels, sample names, search aliases and examples into all other editions. Use the [terminology and review checklist](EDITORIAL.md). Compare every changed translation with the Japanese steps and the actual screen, including negative instructions. Have an independent reviewer record omissions, changes of meaning and limits of the review. Resolve each finding before recording the review. AI review does not imply native-speaker sign-off.
5. Update `reviewedAt` to the review date. Run the report below to see pending work. Record only IDs actually reviewed in every language. Include `_ui` only when the shared reader text has been checked. Inspect the resulting `reviews.json` diff. Keep partially translated changes on a separate branch.

```powershell
node --import tsx tools/review-docs.mts
# Example after a completed editorial review of these two guides
node --import tsx tools/review-docs.mts --reviewed sharing memory-history
node --import tsx tools/review-docs.mts
```

Preview structurally complete drafts with `npm run dev -- --host 127.0.0.1` and open `/docs/` on the printed local origin. The development server permits pending reviews so editors can check the rendered text. It still validates the language and section inventory.

The report exits with a nonzero status for pending reviews. A record links the source revision, common task definition, the Japanese text, the local translation and its image references. The tool directory also tracks its API contract. A production build rejects missing or stale records and verifies actual image bytes. A hash detects an edit after review. It cannot evaluate accuracy. CI and the build never sign off on changes.

## Replace a screenshot

Use the Focus components at the cited revision and synthetic data. Confirm the permitted surface in [the asset manifest](../design/ASSET_MANIFEST.md). Use a dedicated local fixture with a demo repository when a view requires signed-in presentation. Never use a real account or imply that a sample connector is live. Inspect every frame for personal information, keys, notifications, browser chrome and unrelated content.

Capture the same step in all ten languages. Save each uncropped WebP under `assets/docs/focus/<locale>/` in the repository. For each figure, `figures.json` lists four `[centerX, centerY, digest, previewWidth, previewHeight]` entries in this order.

| Index | Environment | CSS pixels |
| --- | --- | --- |
| 0 | PC dark | 1440 × 900 |
| 1 | PC light | 1440 × 900 |
| 2 | Phone dark | 390 × 844 |
| 3 | Phone light | 390 × 844 |

Set the preview rectangle in source pixels. Keep the relevant field label and action in view. Include the whole confirmation dialog when possible. Compute the SHA-256 digest of the final file in base64url without padding. `shotPath` uses its first 12 characters in `<figure>-<pc or phone>-<dark or light>-<prefix>.webp`. Confirm the crop, full-size link, step title and theme on each device. Keep a readable text alternative and the synthetic-data disclosure. A phone viewport capture is separate from a physical phone test.

## Search and discovery

For mobile directions, check the bottom dock and the More directory in Focus. `mobileRoutes` in `catalog.ts` resolves the labels through the app's navigation dictionary. The reader and its search suggestions use the same path. Check both the automatic viewport choice and manual device switch.

`build.ts` uses the same static renderer for development and production. The client fetches one `/docs/search-<lowercase locale>.json` on demand. The previous `/docs/search-index.json` retains the Japanese and English editions. Queries are evaluated locally. An internal same-tab navigation can pass the current search through session storage with a 30-second validity window. The next reader consumes it. Storage is optional. Keep terms out of URL parameters, telemetry, log requests and persistent preferences. Keep existing public measurement boundaries when adding articles.

Source pins, headings, breadcrumbs, canonicals and alternate languages are present in the HTML. FAQ data mirrors the visible answers. Verify `sitemap.xml`, `robots.txt` and `llms.txt` alongside the existing LP, solutions and legal routes. The optional `PUBLIC_SITE_URL` is an HTTP(S) origin. Production canonicals use `https://guilduo.com`. Leave `docs.guilduo.com` reserved.

## Test and publish

Run from the repository root with the same local example configurations as CI. Use an installed Chrome or point `QF_CHROME_PATH` to it.

```powershell
npm run design:check
npm run check
npm test
npm run build
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
# In a second terminal
npm run docs:verify -- http://127.0.0.1:4173
npm run solutions:verify -- http://127.0.0.1:4173
npm run launch:verify -- http://127.0.0.1:4173 --built
```

Local browser checks visit the complete static tree with JavaScript disabled at 320, 768 and 1440 pixels. They also exercise the enhanced reader, keyboard, navigation, search, examples, language changes, theme, clipboard and failure recovery. Inspect any failure captures under `.qa-artifacts/public-docs/`. Try the mobile search field with the keyboard open. Verify focus after closing an image, direct links to steps, both light and dark modes, and a second browser engine.

For an authorized release, record the last healthy Site deployment and commit first. Isolate the reviewed Docs delta, wait for PR and main CI, verify the exact main revision and run the existing Appwrite Site workflow. A deployment includes the whole static tree. Check for unrelated landing page or application changes before dispatch. Leave the Worker and database untouched.

After deployment, check the actual public HTML against the reviewed build for every edition, including deep links, sources, images, alternate links, search indexes, error paths and a real HTTP 404. Run `npm run docs:verify -- https://guilduo.com` for representative static pages and interactive scenarios. Confirm the existing LP, Web App and compatibility paths still work. Keep published evidence separate from pre-release checks. If the Site is unhealthy, stop rollout, use the last known good Site deployment through the authorized recovery process and repeat verification. Publish any correction through the same ten-language and CI checks.

The browser verifier blocks outgoing writes. It reports Cloudflare RUM and host browser checks separately. A host check only counts when the official site's injected script runs in a blank child frame and that same frame requests its check. A POST from the Docs page itself to the check path still fails verification. Review any other write as a release issue.

The [source notes](SOURCES.md), [discovery audit](SEO_AEO_REVIEW.md) and [publication log](PUBLICATION.md) retain evidence for earlier releases. Indexing and search ranking require separate evidence.

## Verified locally on 2026-10-05 (Asia/Tokyo)

- Public `main` source revision:
  `5125178d48e94be8d8a16d401fd992da5d8a2b5d` (live GitHub SHA rechecked).
- 12 Japanese and 12 English pages emitted in the production build; source links
  and publication status documented in `SOURCES.md`.
- `npm run check`, subsequent TypeScript check, `npm run design:check`, production
  build and scoped `git diff --check`: passed.
- Publication candidate automated tests: 457 passed, including 11 Docs tests.
  This candidate is based on deployed `main`; the original checkout's additional
  unpublished application tests and changes are excluded. Public URL and
  host-routing checks also passed after the documentation update.
- Real Chrome against the final production preview: 111/111 checks passed,
  including all 24 articles without JavaScript at 320/768/1440px, search, clipboard,
  language, theme, keyboard and expected-failure recovery. Desktop/mobile and
  Light/Dark screenshots were also inspected. Existing LP verification passed
  with the new Docs links.
- Local static discovery endpoints served the expected content types; a missing
  article returned 404. Production publication and live host checks subsequently
  passed; Search Console submission has not been performed.

Local evidence: `.qa-artifacts/docs-browser.log`, `docs-build.log`,
`docs-tests.log`, `docs-launch.log` and `.qa-artifacts/public-docs/` screenshots. These generated
artifacts remain ignored and are not published as documentation.

## Production verification

The final candidate passed 459 automated tests and GitHub CI. Published Docs
passed 111 Chrome scenarios and 39 HTTP/discovery/crawler user-agent checks.
All 24 pages are readable without JavaScript; missing Docs paths return a real
404. Existing LP, Web App and compatibility entries still boot and load assets.
The browser verifier blocks host-injected Cloudflare RUM uploads before sending
them and reports that separately from forbidden application writes. This does
not change the host's analytics policy. Real-phone usability and verified crawler
IP access remain separate from browser emulation and user-agent probes.
