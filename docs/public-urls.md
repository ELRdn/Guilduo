# Guilduo 公開URLガイド

最終更新: 2026-10-05

この文書は、Guilduoの公開URLを人間とエージェントが同じ理解で扱うための早見表である。新しいユーザー向けリンク、README、接続手順には、原則として以下の正式URLを使う。

## 公式LPの配信先（10言語）

日本語の正式入口は https://guilduo.com/ 。英語は `/lp/en/` を維持し、`/lp/es/`、`/lp/pt-br/`、`/lp/fr/`、`/lp/de/`、`/lp/ko/`、`/lp/zh-hans/`、`/lp/zh-hant/`、`/lp/ru/` を静的に生成する。DocsはLPと同じ言語で案内する。活用例は日英の2言語で、他の言語から英語へ移動するリンクには (EN) を付ける。

ログインと無料登録は https://app.guilduo.com/ 、匿名デモは https://app.guilduo.com/?demo=1 に案内する。デモは架空のデータを使い、変更は保存しない。LPからのデモリンクは `&lang=ja` などの対応言語タグを追加する。初回表示で保存済みのアプリ言語を優先し、デモから設定を書き換えない。

## まず使うURL

| 用途 | 正式URL | 説明 | 状態 |
| --- | --- | --- | --- |
| 公式サイト / LP | https://guilduo.com/ | Guilduoの紹介、機能説明、公開入口 | READY |
| 英語LP | https://guilduo.com/lp/en/ | 英語の公式LP | READY |
| Web App | https://app.guilduo.com/ | **Guilduo**の正式Web App。表示を切り替えても共通の入口を使う。 | READY |
| MCP | https://mcp.guilduo.com/mcp | OAuth対応Remote HTTP MCP | READY |
| Appwrite API | https://api.guilduo.com/v1 | Appwrite SDKとWorkerが使うAPI endpoint | READY |
| Documentation | https://guilduo.com/docs/ | 日本語Docsの正式URL（同じSiteに静的生成） | READY / PUBLISHED |
| English Documentation | https://guilduo.com/docs/en/ | 英語Docsの正式URL | READY / PUBLISHED |
| Japanese use cases | https://guilduo.com/solutions/mcp-task-management/ · https://guilduo.com/solutions/ai-agent-handoff/ | MCP task management / human review | READY / PUBLISHED |
| English use cases | https://guilduo.com/solutions/en/mcp-task-management/ · https://guilduo.com/solutions/en/ai-agent-handoff/ | English use cases | READY / PUBLISHED |
| Documentation subdomain | https://docs.guilduo.com/ | 将来の移行・redirect用予約 | Reserved / Future |
| Privacy | https://guilduo.com/privacy/ | `PRIVACY.md`を正本とする静的ページ | READY / PUBLISHED |
| Terms | https://guilduo.com/terms/ | `TERMS.md`を正本とする静的ページ | READY / PUBLISHED |
| バグ報告 | https://github.com/ELRdn/Guilduo/issues | 公開GitHub Issues | READY |
| 個別問い合わせ・データ削除依頼 | mailto:el2radon2official@gmail.com | 公式運営者Radonの個別受付窓口 | OPERATOR CONFIRMED / POLICY PUBLISHED |

2026-10-02の未認証確認では、公式LP・Web App・OAuth metadataへ到達し、MCP healthは56ツールを報告。`www.guilduo.com`はDNS未解決。Privacy／Termsの本番URLはHTTP 200でも既存アプリへのfallbackで、本文配布を確認できない。配備後はステータスだけでなく見出し・本文・canonicalを確認する。[確認記録](launch-readiness.md)

### 新規ユーザーへ案内する入口

1. Guilduoを知る人には [guilduo.com](https://guilduo.com/) を案内する。
2. 実際に作業を始める人には [Guilduo](https://app.guilduo.com/) を案内する。
3. AIクライアントを接続する人には https://mcp.guilduo.com/mcp を案内する。

Focus対応候補は既存のAll for ADHDの入口を保ち、サインイン後にFocusを標準表示する。設定で従来表示を選べる。/next/all-for-adhd/ と /next/relay-forge/ はAppwrite Site内のデプロイpathであり、新規ユーザー向けの正式入口ではない。Guilduo / Relay Forge は /next/relay-forge/ の互換pathとして残す。

## 公開URLと内部pathの関係

| path / hostname | 役割 | 新規導線での扱い |
| --- | --- | --- |
| https://guilduo.com/ | LP内部path /lp/ へrewriteされる公式root | 使う |
| https://guilduo.com/lp/en/ | 英語LP | 使う |
| https://guilduo.com/lp/ | 日本語LPの互換path | 公式rootを優先する |
| https://app.guilduo.com/ | All for ADHD内部path /next/all-for-adhd/ へrewriteされる公式root | 使う |
| https://app.guilduo.com/next/all-for-adhd/ | All for ADHDの内部デプロイpath | 新規リンクに使わない |
| https://app.guilduo.com/next/relay-forge/ | Relay Forgeの内部デプロイ・互換path | 新規リンクに使わない |
| /interaction-lab/ | ローカル開発・キャプチャ用のソースroute | 本番URLとして案内しない |
| Appwrite generated domain | 検証・rollback用のSite URL | 新規ユーザーへ案内しない |
| questforge-gateway.guangchuannaito.workers.dev | 旧Workerの互換・rollback URL | 新規MCP登録に使わない |
| www.guilduo.com | apexへのredirect用hostname | DNS/redirect完成まで待機 |

rootのhost-based rewrite、compatibility path、assetの相対解決は [docs/appwrite-site-routing.md](appwrite-site-routing.md) と [site-routing.ts](../site-routing.ts)で管理する。catch-all rewriteで /assets/ や既存pathを置き換えてはいけない。

## サービスの境界

- https://app.guilduo.com/ はブラウザで使うWeb Appである。
- https://mcp.guilduo.com/mcp はAIクライアントがOAuthで接続するMCP endpointである。
- https://api.guilduo.com/v1 はAppwrite APIであり、ブラウザで開くWeb AppやMCP endpointではない。
- `https://app.guilduo.com/api/v1/*` は段階的に有効化するWeb専用の内部REST経路。既存Workerへ直接配送し、MCPの公開URL・Appwrite SDKの接続先は変更しない。利用者の接続設定には案内しない。
- APPWRITE_ENDPOINTは通常 https://api.guilduo.com/v1 を指す。
- APPWRITE_SITE_ENDPOINTはAppwrite Sitesのdeployment・Web Platform管理APIに使うリージョナルendpointであり、ユーザー向けURLではない。

WorkerのRESTとMCP、Appwrite Auth/TablesDB、Agent Registryの保存先を混同しない。構成の詳細は [API_MCP_SETUP.md](../API_MCP_SETUP.md) と [PROJECT_SPEC.md](../PROJECT_SPEC.md)を参照する。

## エージェント向けリンク規則

- 新しいユーザー向け説明、接続レシピ、サンプル、画面内リンクには正式URLを使う。
- 旧URLを説明する場合は「互換」「rollback」と明記し、正式URLと同列の新規候補として見せない。
- QuestForgeという名前は、CLI、MCP ID、storage key、環境変数、既存route、schema、型、ファイル名などのtechnical identifierでは維持する。
- URLやrouteを変更するときは、先に site-routing.ts と tests/site-routing.test.ts を確認し、この文書と docs/appwrite-site-routing.md を同期する。
- Token、API Key、Client Secret、完全なUIDはURL、ログ、接続例へ書かない。


## Focus Docs の公開パス

日本語は `/docs/`、英語は `/docs/en/`。スペイン語、ブラジルポルトガル語、フランス語、ドイツ語、韓国語、簡体字中国語、繁体字中国語、ロシア語のパスは順に `/docs/es/`、`/docs/pt-br/`、`/docs/fr/`、`/docs/de/`、`/docs/ko/`、`/docs/zh-hans/`、`/docs/zh-hant/`、`/docs/ru/` とする。すべて `https://guilduo.com` 上で末尾に `/` を付ける。10言語で記事IDと節IDを共有し、記事ごとに同時更新する。[校閲・配備手順](../public-docs/README.md)。

## Public Docs implementation (2026-10-05)

公開先は`https://guilduo.com/docs/`、英語は`https://guilduo.com/docs/en/`。既存Siteへ静的同梱し、DNS追加とroot rewrite変更は不要。`docs.guilduo.com`は予約維持。2026-10-05に日英24記事の実本文・canonical・リンク、検索索引、robots、sitemapと未知pathの実HTTP 404を本番確認済み。Privacy／Termsも静的本文を配信している。商品・正式ReleaseのGoとは別に扱う。[公開記録](../public-docs/PUBLICATION.md)、[更新と公開確認](../public-docs/README.md)。
