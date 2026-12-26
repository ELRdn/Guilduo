/**
 * Loopback-only verification of the built signed-in app. The Appwrite account
 * is synthetic. All other API routes enter the real Worker using DEV auth, a
 * process-local Appwrite state store and all migrations in SQLite.
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, sep, extname } from "node:path";
import { once } from "node:events";
import { pathToFileURL } from "node:url";
import worker from "../../worker/src/index.ts";
import { focusFixture } from "../focus-fixture.ts";
import { FakeR2Bucket } from "../test-helpers.ts";
import { fakeImages } from "../image-fixture.ts";
import type { Quest } from "../../types/questforge.ts";
import type { FocusSnapshot } from "../../shared/focus.ts";

type Fixture = Awaited<ReturnType<typeof focusFixture>>;
const mime: Record<string, string> = {
  ".webp": "image/webp",
  ".js": "text/javascript",
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".json": "application/json",
  ".ico": "image/x-icon",
};
const decode = async <T>(res: Promise<Response>): Promise<T> => {
  const response = await res;
  if (!response.ok) throw Error(await response.text());
  return (await response.json()) as T;
};
async function seed(f: Fixture) {
  const web = <T>(path: string, value: unknown, method = "POST") => decode<T>(f.web(path, method, value));
  const tool = async (name: string, input: Record<string, unknown>) => {
    const body = await decode<{ result: { isError?: boolean; structuredContent: { quest: Quest } } }>(
      f.mcp(name, input),
    );
    if (body.result?.isError || !body.result?.structuredContent) throw Error(JSON.stringify(body));
    return body.result.structuredContent;
  };
  await web(
    "/v1/profile",
    { displayName: "あなた", handle: "mei_dev", bio: "Guilduoの開発と企画を担当しています。" },
    "PATCH",
  );
  await web("/v1/agents/" + f.agentId, { displayName: "シアン", role: "開発", provider: "Codex" }, "PATCH");
  for (const [agentId, displayName, role] of [
    ["claude", "Claude", "レビュー"],
    ["gemini", "Gemini", "リサーチ"],
  ]) {
    await web("/v1/agents", {
      agentId,
      displayName,
      role,
      provider: displayName,
      allowedScopes: ["quests:read", "chat:read", "chat:write"],
    });
  }
  const date = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(new Date());
  const create = async (title: string, category: string, opts: Record<string, unknown> = {}) =>
    (await web<{ quest: Quest }>("/v1/quests", { title, kind: "todo", category, ...opts })).quest;
  await create("リリース前の最終確認", "Guilduo", {
    scheduledDate: date,
    scheduledTime: "10:00",
    estimatedMinutes: 45,
    planningState: "scheduled",
  });
  await create("チュートリアルの原稿を整える", "Founbug", {
    scheduledDate: date,
    scheduledTime: "14:00",
    estimatedMinutes: 60,
    planningState: "scheduled",
  });
  const cyan = { id: f.agentId, type: "agent", label: "シアン", handoffState: "working" };
  for (const [title, reason, checkTarget, category] of [
    [
      "スマホの予定名を2行まで表示",
      "長い予定名が途中で切れていました。",
      "日表示の予定名を最大2行にしてもよいですか？",
      "Guilduo",
    ],
    [
      "初回ガイドの文言を見直す",
      "初めての利用者から、最初の操作が分かりづらいという意見がありました。",
      "ボタンの文言が、実際の学習内容を伝えているか確認してください。",
      "Founbug",
    ],
  ]) {
    const source = await create(
      category === "Guilduo" ? "カレンダーの日表示を調整" : "初回ガイドの導線を改善",
      category,
      { assignee: cyan, estimatedMinutes: 90, dueDate: date },
    );
    const review = {
      questId: source.id,
      requestKey: "first-check",
      title,
      reason,
      checkTarget,
      completionCriteria: "内容を確認し、修正の有無を回答してください。",
      expectedUpdatedAt: source.updatedAt,
    };
    await tool("request_human_review", { ...review, dryRun: true });
    await tool("request_human_review", { ...review, dryRun: false });
  }
  for (const title of [
    "デザインの実装をレビュー",
    "メニューの順番を見直す",
    "毎日の予定を整理する",
    "入力画面のテスト",
    "データ移行を確認",
    "画像を選ぶ手順を書く",
    "関連する記憶を整理",
    "長い名前の表示を確認",
  ]) {
    await create(title, "Guilduo", { planningState: "backlog" });
  }
  await web("/v1/productivity/notes", {
    operationId: crypto.randomUUID(),
    title: "次回の打ち合わせ",
    body: "共有する議題は画面の見直しです。\n自分用の非公開メモ。",
    questId: "",
  });
  const id = crypto.randomUUID();
  await web("/v1/focus/channels", {
    name: "全体",
    topic: "チームへの連絡と相談",
    agents: [f.agentId, "claude", "gemini"],
    shared: false,
    requestId: id,
  });
  await web("/v1/focus/messages", {
    channel: id,
    requestId: crypto.randomUUID(),
    content: "@シアン スマホ版の表示を確認してください。",
    mentions: [f.agentId],
  });
  await tool("post_guild_message", {
    channel: id,
    requestId: crypto.randomUUID(),
    content: "@あなた スマホの文字サイズについて、日表示と週表示を分けて検討しましょう。",
    mentions: ["@owner"],
  });
  await web("/v1/focus/channels", {
    name: "デザイン",
    topic: "設計の相談",
    agents: [f.agentId],
    shared: false,
    requestId: crypto.randomUUID(),
  });
  await web("/v1/knowledge/capture", {
    requestId: crypto.randomUUID(),
    title: "表示の共通ルール",
    content: "日表示の予定名は可読性を優先します。",
    kind: "decision",
    scope: "global",
    epistemic: "human_statement",
    sources: [{ reference: "企画レビュー", version: "1", excerpt: "", availability: "reported" }],
    reason: "長い予定名の内容を読み取れるようにするため。",
  });
  return id;
}
export async function createFocusServer(desiredPort = 0, withData = true) {
  const f = await focusFixture(withData);
  f.env.AGENT_AVATARS = new FakeR2Bucket();
  f.env.IMAGES = fakeImages();
  const channel = withData ? await seed(f) : "";
  const root = resolve("dist");
  let origin = "",
    signedIn = true;
  const token = f.env.DEV_BEARER_TOKEN!;
  const server = createServer(async (req, res) => {
    const json = (obj: unknown, status = 200) => {
      res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(JSON.stringify(obj));
    };
    try {
      if (req.headers.host !== new URL(origin).host || (req.headers.origin && req.headers.origin !== origin))
        return json({}, 403);
      const url = new URL(req.url ?? "/", origin),
        path = url.pathname;
      if (url.origin !== origin) return json({}, 403);
      if (path === "/v1/account/sessions/current" && req.method === "DELETE") {
        signedIn = false;
        return json({});
      }
      if (path.startsWith("/v1/account")) {
        if (!signedIn) return json({ code: 401, type: "user_unauthorized", message: "Signed out" }, 401);
        if (path === "/v1/account/jwts" && req.method === "POST") return json({ jwt: token });
        if (path === "/v1/account" && req.method === "GET")
          return json({ $id: f.uid, email: "mei@example.test", name: "Mei", prefs: {} });
        return json({}, 404);
      }
      if (path.startsWith("/v1/") || path === "/mcp" || path === "/health") {
        // This bridge must never authorize a real provider, sync, send push,
        // create subscriptions, or accept secrets from a local preview.
        if (
          path.startsWith("/v1/integrations/") ||
          /\/toggl-focus-task$/.test(path) ||
          (req.method !== "GET" &&
            !(req.method === "PUT" && path === "/v1/notifications/settings") &&
            /^\/v1\/(?:notifications|billing|webhooks)(?:\/|$)/.test(path))
        )
          return json({ error: { code: "offline_qa", message: "外部サービスは検証環境では利用できません。" } }, 403);
        const ticketUpload = req.method === "PUT" && /^\/v1\/quest-images\/uploads\/[\w-]+$/.test(path);
        if (
          !signedIn ||
          !req.headers.authorization ||
          (!ticketUpload && req.headers.authorization !== "Bearer " + token)
        )
          return json({ code: 401 }, 401);
        const blocks: Buffer[] = [];
        for await (const block of req) blocks.push(Buffer.from(block));
        const raw = Buffer.concat(blocks);
        const headers = new Headers({
          authorization: req.headers.authorization,
          origin: "https://app.guilduo.com",
          "content-type": req.headers["content-type"] || "application/json",
        });
        for (const key of ["if-match", "if-none-match", "x-expected-updated-at", "accept"])
          if (typeof req.headers[key] === "string") headers.set(key, req.headers[key]);
        const response = await worker.fetch(
          new Request((path === "/mcp" ? "https://mcp.guilduo.com" : "https://app.guilduo.com") + path + url.search, {
            headers,
            method: req.method,
            ...(raw.length ? { body: raw } : {}),
          }),
          f.env,
          {
            waitUntil(p) {
              p.catch(() => {});
            },
          },
        );
        res.writeHead(response.status, {
          "content-type": response.headers.get("content-type") || "application/json",
          "cache-control": "no-store",
        });
        res.end(Buffer.from(await response.arrayBuffer()));
        return;
      }
      const file = resolve(
        root,
        path === "/" ? "next/all-for-adhd/index.html" : path.slice(1) + (path.endsWith("/") ? "index.html" : ""),
      );
      if (!file.startsWith(root + sep) || !Object.hasOwn(mime, extname(file))) return json({}, 404);
      const bytes = await readFile(file);
      const content = file.endsWith(".js")
        ? bytes
            .toString()
            .replaceAll("https://api.guilduo.com/v1", origin + "/v1")
            .replaceAll("https://mcp.guilduo.com", origin)
        : bytes;
      res.writeHead(200, {
        "content-type": mime[extname(file)]!,
        "cache-control": "no-store",
        "content-security-policy": "connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'",
      });
      res.end(content);
    } catch (e) {
      if (!res.headersSent) json({ message: e instanceof Error ? e.message : "local error" }, 500);
      else res.end();
    }
  });
  server.listen(desiredPort, "127.0.0.1");
  await once(server, "listening");
  const addr = server.address();
  if (!addr || typeof addr === "string") throw Error("missing listener");
  origin = "http://127.0.0.1:" + addr.port;
  return {
    origin,
    channel,
    fixture: f,
    close: () => {
      server.close();
      server.closeAllConnections();
      f.close();
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void createFocusServer(Number(process.argv[2] || 8763), !process.argv.includes("--empty"))
    .then((s) => {
      console.log("Focus local QA ready", s.origin);
      const stop = () => {
        s.close();
        process.exit(0);
      };
      process.on("SIGINT", stop);
      process.on("SIGTERM", stop);
      process.stdin.setEncoding("utf8");
      process.stdin.on("data", (s) => {
        if (String(s).trim() === "stop") stop();
      });
    })
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    });
}
