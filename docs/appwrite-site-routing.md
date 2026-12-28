# Appwrite Siteの公開host routing

2026-12-27の新LPは[公開URLガイド](public-urls.md)の10言語に対応。日本語のroot rewriteは維持し、その他9言語は `dist/lp/<小文字の言語タグ>/index.html` から直接配信する。ホストやCloudflareルールの追加は不要。

> 現在のキャッシュはTTL120秒＋SWR3600秒。下部の「2026-09-21 current cache policy after old-shell startup verification」を現行契約として優先する。120/120秒・最大240秒という記述は変更前の履歴。

このリポジトリは、LPとWeb App（All for ADHD・Relay Forge）を1つのAppwrite Siteの同じactive deploymentへ梱包します。hostごとに異なるHTMLを返す処理はAppwrite Siteの静的ファイルツリーへ埋め込まず、CloudflareのURL Rewriteで入口だけを切り替えます。正式URLの利用ルールは[`public-urls.md`](public-urls.md)を参照してください。

この方式は本番へ反映済みです。`https://guilduo.com/`は公式LP、`https://app.guilduo.com/`はGuilduoの正式Web Appとして案内します。

2026-10-22：正式Web AppをAll for ADHD（`/next/all-for-adhd/`）へ切り替える（オーナー承認）。`site-routing.ts`の契約は変更済み。本番反映にはCloudflareのrewrite先とCache Ruleの変更（下記「2026-10-22 Web AppをAll for ADHDへ切り替える手順」）が必要。Relay Forgeは`/next/relay-forge/`のcompatibility pathとして残す。

## 採用方式

| 公開URL | Cloudflare edge | Appwrite Siteの内部path | canonical |
| --- | --- | --- | --- |
| `https://guilduo.com/` | `/`を`/lp/`へrewrite | `/lp/` | `https://guilduo.com/` |
| `https://guilduo.com/lp/en/` | 変更なし | `/lp/en/` | `https://guilduo.com/lp/en/` |
| `https://guilduo.com/docs/` | 変更なし | `/docs/` | `https://guilduo.com/docs/`（静的Docs・公開済み） |
| `https://guilduo.com/docs/en/` | 変更なし | `/docs/en/` | `https://guilduo.com/docs/en/`（英語Docs・公開済み） |
| `https://app.guilduo.com/` | `/`を`/next/all-for-adhd/`へrewrite | `/next/all-for-adhd/` | `https://app.guilduo.com/` |
| `https://app.guilduo.com/next/all-for-adhd/` | 変更なし | `/next/all-for-adhd/` | `https://app.guilduo.com/` |
| `https://app.guilduo.com/next/relay-forge/` | 変更なし | `/next/relay-forge/` | `https://app.guilduo.com/`（Relay Forge・compatibility path） |
| Appwrite generated domain | 変更なし | 全deployment tree | 検証・rollback用 |

正本のroute契約は[`site-routing.ts`](../site-routing.ts)です。2つのrewriteはroot pathにだけ適用し、`/assets/`、`/lp/`、`/next/`へcatch-all rewriteを適用しません。これにより、ブラウザに表示されるURLとquery stringを保ったまま、既存pathとassetの相対解決を維持できます。

Appwrite Sitesのdomain-level redirectはpath/queryを保持しないため、rootのLP・Web App切替には使いません。`www`のapex redirectだけは、Cloudflare Redirect Ruleでpath/queryを保持する構成にします。

## Appwrite Siteの設定状態

### 静的ページの404 (2026-10-05)

Guilduoの公開入口は実HTMLファイルを持ち、アプリの画面移動はhash navigationを使う。
Focus Docs は既存の `/docs/` に10言語を静的生成する。[言語別パス](public-urls.md#focus-docs-の公開パス)と各記事の末尾の `/` を維持し、個別のホストや書き換えを追加しない。配備後はワークフローが確認する日英に加えて、残る8言語でも本文・代替言語・検索・画像と存在しない記事の応答を確認する。

SiteのSPA用`fallbackFile: index.html`は存在しないDocsにもアプリをHTTP 200で返すため、
静的Siteでは`fallbackFile: ""`を使用する。手動Site workflowは配備前に
`tools/ensure-static-site-routing.mts`で設定を確認する。対象Site、static adapter、
全公開入口のHTMLを検査し、既知のindex.html fallbackだけを解除する。
それ以外の設定とactive deploymentは維持し、未知のfallbackやSSRへは適用しない。
配備後に既存LP・Web App・互換pathと、存在しないDocsの実HTTP 404を確認する。
fallback設定は新しいdeployment作成時に取り込まれるため、設定更新だけでは
既存deploymentの応答は変わらない。新deploymentを作成・有効化してから
workflowが日英Docs本文と未知のDocs pathのHTTP 404を検査する。

Appwrite公式の[静的SiteとSPA fallback](https://appwrite.io/docs/products/sites/rendering/static)
および[Site更新API](https://appwrite.io/docs/references/cloud/server-rest/sites#update)を参照。

- [x] 既存のAppwrite Siteで、`app.guilduo.com`を**Active deployment**のCustom Domainとして維持する。
- [x] 同じSiteへ`guilduo.com`を追加し、**Active deployment**を使用する。Redirect設定にはしない。
- [x] Appwriteが提示するapex向けのDNS設定をCloudflareへ反映する。
- [x] generated domainは削除せず、deployment確認とrollbackの入口として残す。

`app.guilduo.com`と`guilduo.com`は別hostnameとしてverificationが必要です。どちらも確認済みで、apexのrewriteを有効化しています。

## CloudflareのRule契約

URL Rewrite Ruleを2つ、記載順を変えずに作成します。Dashboardでは「Rewrite to > Static」で設定し、query stringはPreserveにします。ホスト条件でrewriteを評価するため、対象hostnameのDNSレコードはCloudflareでプロキシ（orange cloud）を有効にしてください。DNS onlyのままではCloudflare Ruleは実行されません。

### 1. Official Site root

条件:

```text
(http.host eq "guilduo.com" and http.request.uri.path eq "/")
```

rewrite path:

```text
/lp/
```

### 2. Web App root

条件:

```text
(http.host eq "app.guilduo.com" and http.request.uri.path eq "/")
```

rewrite path:

```text
/next/all-for-adhd/
```

### 3. `www` redirect

別のRedirect Ruleで、`www.guilduo.com`の全pathを`https://guilduo.com`へ301または308 redirectします。pathとqueryは保持してください。`www`をAppwrite Siteのactive deployment domainとして追加する必要はありません。

Cloudflare URL Rewriteはhostnameを変更できないため、DNSの向き先は各hostnameとも同じAppwrite Siteのactive deploymentに揃えます。hostを変える必要がある構成へ変更する場合は、Origin Ruleを別途設計し、今回の2つのpath rewriteへ混ぜません。

## BuildとGitHub Actions

### Web Appの公開HTMLキャッシュ（2026-09-20）

Cloudflare Cache Rule `Guilduo public app shell` を有効化した。静的HTMLを毎回Appwriteまで取得する待ちを減らすため、次の条件だけを対象にする。

```text
(http.host eq "app.guilduo.com" and http.request.uri.path in {"/" "/next/relay-forge/"} and http.request.uri.query eq "" and http.request.method in {"GET" "HEAD"} and not any(http.request.headers.names[*] eq "authorization"))
```

- Cache eligibility: **Eligible for cache**。
- Edge TTL: **Ignore cache-control header and use this TTL / 120 seconds**。
- Browser TTL: **Respect origin TTL** を明示設定する。設定を省略するとzoneの4時間設定が適用されたため、省略しない。応答の `Cache-Control: public, max-age=0, must-revalidate` を確認済み。
- Cache keyは既定値。host/path/queryをまとめる設定は追加しない。
- 対象は利用者によらず同じ静的アプリHTMLのみ。OAuth callbackを含むquery付きURL、Authorization付き要求、Appwrite API、Worker REST/MCP、LPは対象外。HTMLに個人情報を埋め込む方式へ変更する前にこのルールを無効化・再設計する。

反映確認では通常URLで `CF-Cache-Status: HIT` と `Age`、query付き検証URLで `DYNAMIC` を確認した。CDNが空の場合は配信元を待つ。キャッシュヒットだけを初回表示や保存時間の改善として報告しない。

#### 公開HTMLのバックグラウンド更新（2026-09-21）

Cache Response Rule `Guilduo public app shell background refresh` は、上記の要求条件に加えて、応答が200・Content-Typeがtext/html・Set-Cookieなし・Cache-Controlにpublicあり、private/no-store/no-cacheなしの場合だけに限定する。各directiveで **Cloudflare only** を有効にし、`max-age=120`、`stale-while-revalidate=120` を設定し、`must-revalidate` を除去する。ブラウザへ渡す元の `public, max-age=0, must-revalidate` は維持する。応答ヘッダーやCookie自体を削除しない。

これはキャッシュ評価前の応答ルールであり、通常のResponse Header Transformとは異なる。[公式設定仕様](https://developers.cloudflare.com/cache/how-to/cache-response-rules/settings/)を参照。公開HTMLを限定purgeしてから、SEA拠点で `UPDATING`・Age 192秒・取得355msを確認し、元のブラウザ向けCache-Controlも維持した。これは公開HTMLのHTTP計測で、GUI全体の完了時間ではない。CDNが空、猶予外、または再検証必須の別directiveがある場合は配信元を待ち得る。

Siteは古いhashed assetを保持しない。旧JSのURLがHTTP 200でもHTML fallbackを返すことがあるため、200だけでは可用性を証明できない。キャッシュを有効なまま配備すると最大240秒（TTL120秒＋更新猶予120秒）、古いHTMLが削除済みJSを参照する危険がある。次の順序を必須とする。

1. Dashboardで上記のCache RuleとCache Response Ruleを**両方**一時的に無効化し、反映を待つ。応答ルールだけ残さない。
2. 通常URLとcompatibility pathの応答が `DYNAMIC` または `BYPASS` になったことを確認して配備する。`tools/deploy-appwrite-site.sh` は公開origin指定時に両入口を検査し、`HIT` だけでなく `MISS`・`EXPIRED` 等でも**upload前に停止する**。通信失敗でも配備しない。queryやリクエストのno-cacheで検査を回避しない。
3. 新しいHTMLの参照先JS/CSSが正しいContent-Typeで返ることとアプリの起動を確認する。
4. 両ルールの無効化が反映してから旧HTMLの保持期限240秒が過ぎたことを確認し、両ルールを再度有効にする。新しいbundleと `HIT`、ブラウザ側の元のCache-Controlを確認する。

現行CLIトークンではcache purgeが拒否されるため、自動purge済みと扱わない。管理画面のCustom Purge / URLで公開入口2件だけを指定したpurgeは実施し、MISSを確認済み。ただし自動配備は引き続き両ルール停止・検証・240秒期限の手順を使う。緊急時は両ルールを無効化したまま既知のdeploymentへrollbackする。zone全体のpurgeや他ルールの置換は不要。CLIで公開originを省略する古いgenerated-domain向け経路にはこの検査がないため、公式Web Appの配備では `APPWRITE_SITE_URL` を必ず指定する。

Buildは従来どおり`dist/`全体をAppwrite Siteへuploadします。`dist/lp/`、`dist/lp/en/`、`dist/next/`、`dist/next/relay-forge/`を削除したり、生成HTMLを手で編集したりしません。

#### 次の配備からの旧asset保持

`tools/retain-site-assets.mts` は新しいbuildに、前回までの公開hashed assetを追加する。`/assets/retained-releases.json` にファイル名・SHA-256・サイズ・退役時刻を保存し、新buildで使われなくなってから48時間保持する。最後のbuild日時から48時間ではないため、長期間更新していなかったアプリも保護する。現行buildのファイルと旧assetの同名・内容違い、取得失敗、HTML fallback、ハッシュ不一致、パス逸脱は配備を停止する。API、認証情報、ユーザーデータは取得しない。

手動Site配備とTagged Releaseの両workflowは、公開HTMLの非キャッシュ確認→新鮮なdistへの旧asset追加→archive作成→既存uploadガードの順で実行する。同じconcurrency groupを使い、前回manifestを読んだ二つの配備が互いの保持履歴を消すことを防ぐ。manifestとassetの破損や256MiBの保持上限に達した場合は、旧assetを勝手に間引かず配備を止める。

初回だけは現在の本番と同じフロントエンドbuildを使い、手動workflowの `retention_bootstrap=true` でmanifestを作る。既存の公開HTMLが参照するJS/CSSとbuildの実バイトを比較し、不一致ならseedを拒否する。以後manifest欠落時の自動再初期化はしない。準備済みdistへの再実行も拒否するので、再試行時はbuildからやり直す。

初回seedは2026-09-21のSite配備（Actions run `35525282430`、main `ec8f7a74`）で完了した。公開manifestは63 assetを記録し、Relay ForgeのJS/CSSはサイズ・SHA-256・Content-Typeが一致した。認証済み画面の起動と、配備後の両キャッシュルール復旧も確認した。

公開originを指定したuploadでは `tools/check-site-archive.mts` が実際のtar.gzを検査する。Python 3標準のtarfileで展開せずに全ファイルのハッシュを計算し、manifestとの一致、公開中の旧asset保持、新旧HTMLの参照先を確認する。リンク・パス逸脱・重複・欠落・改変・上限超過・1時間以上古い準備結果・配備履歴の逆行はupload前に停止する。CI runnerにはPython 3が必要。ディレクトリの準備だけ成功しても、異なるarchiveをuploadすることはできない。

rollbackも旧archiveの直接再配備やAppwriteの旧deployment再activationではなく、戻したいソースから新しいdistをbuildし、**現在本番のmanifestと旧assetを追加してから**新しいarchiveを作る。現行のキャッシュ停止・確認・240秒経過の手順を使う。緊急時に旧deploymentを直接有効化した場合は両ルールを停止したままにし、保持付きbuildへ復旧するまで再有効化しない。

**この追加だけではHTMLのTTL/SWRを延長しない。** 次のフロントエンド配備による旧asset保持・旧HTMLの起動を本番で検証するまでは、両キャッシュルール停止・240秒の既存手順を維持する。配備済みのmanifestを削除したり、旧archiveをそのまま配備して保持履歴を捨てたりしない。

productionのGitHub Environmentでは次を指定します。

```text
PUBLIC_SITE_URL=https://guilduo.com
WEB_APP_URL=https://app.guilduo.com
JOIN_GUILD_URL=https://app.guilduo.com/
```

`WEB_APP_URL`はAppwrite API endpointではありません。Appwrite API Custom Domainの`api.guilduo.com`は有効化・疎通確認済みのため、productionの`APPWRITE_ENDPOINT`は`https://api.guilduo.com/v1`を使います。generated endpointはrollback用に保持します。MCPは別hostの`https://mcp.guilduo.com/mcp`です。

## キャッシュ階層（2026-09-21）

CloudflareのCaching → Tiered CacheでSmart Tiered Cacheを有効化した。既にキャッシュ可能な公開コンテンツについて、下位拠点のMISS時に上位拠点のキャッシュを確認する。[Cloudflare公式の仕様](https://developers.cloudflare.com/cache/how-to/tiered-cache/)を参照。認証APIのキャッシュ許可やHTMLの保持期限は変更していない。Origin Configurationの地域hintは未設定のまま。管理画面で同じスイッチをオフにすると戻せる。

HTMLは引き続きTTL120秒＋SWR120秒。Site配備時は公開HTML用のCache RuleとCache Response Ruleを両方止め、DYNAMIC/BYPASS確認・upload・新asset確認・停止反映から240秒経過・再有効化の手順を守る。Tiered Cacheの有効化を、旧bundle保持やキャッシュ破棄の代替にしない。GUI効果の確認は [`gui-latency-investigation.md`](gui-latency-investigation.md) に記録する。

## HTTP/3の比較設定（2026-09-21）

Cloudflare Speed → Settings → Protocol Optimizationの **HTTP/3 (with QUIC)** をオフにした。zone全体の設定で、HTTP/2・HTTP/2 to Origin・TLS 1.3・0-RTTは変更していない。公開HTMLを同じアプリ内ブラウザで比較すると、HTTP/3のHIT約0.63秒に対してHTTP/2は3回とも約0.13秒になった。測定の範囲とGUI全体の時間は [`gui-latency-investigation.md`](gui-latency-investigation.md) を参照。既存接続にはHTTP/3が残り得るので、切り替えは各応答のprotocolで確認する。

戻す場合は同じ **HTTP/3 (with QUIC)** をオンにする。HTMLのTTL/SWR、認証、保存先やデータ形式には変更がない。HTTP/3を無効化すればすべての利用者が速くなる、という一般的な推奨ではなく、この環境の比較結果に基づく設定。今後ネットワーク条件を変えて再評価する。

## ローカル検証

### Web RESTの同一origin経路

productionではRoute登録用APIが配備用トークンから拒否されたため、2026-09-21に管理画面で正確なRouteを登録した。`WEB_API_ROUTE_MANAGEMENT=dashboard` はこのRouteをDashboard管理とし、WranglerにはMCP custom domainだけを渡す。既存Routeを削除しない。既定値 `wrangler` ではRouteも自動管理する。権限不足を理由にトークンの権限は拡張していない。

Worker配備後、および新経路を有効にしたSite配備前には `tools/check-web-api-route.mts` が認証なしのGETを送り、401・JSONのunauthorized・no-storeを検証する。HTML fallbackやredirect、200のデータ応答、キャッシュ許可、通信失敗は配備を失敗させる。管理画面での登録だけを、APIが動作する証拠にはしない。

`WEB_API_ROUTE_ZONE_ID` にWeb AppのCloudflare zone IDを指定すると、release configは既存Workerに `https://app.guilduo.com/api/v1/*` のRouteを追加する。既存のproxied DNS上でRESTだけを処理し、Appwrite Siteのhost rewriteは変更しない。`/api/*` 全体を割り当ててはいけない。`/api/openapi.json` は既存の静的ファイルである。MCP・OAuth・認証SDKは従来のhostを使う。

先にWorkerだけを配備し、実際のRoute登録、未認証401と `Cache-Control: no-store`、既存HTMLと静的ファイルの配信を確認する。その後、production変数 `WEB_API_BROWSER_ENABLED=true` を設定してSiteを配備する。ブラウザは公式originかつ標準Gatewayの場合だけ新経路を選ぶ。カスタムGateway・ローカルpreviewは従来の接続先を使う。Bearer認証と保存の確定処理は共通で、失敗した書き込みを別hostへ再送しない。

同一originのGETはOriginヘッダーを省くため、Web専用設定APIは明示Originがない場合に限り、正しいWeb API URLとブラウザの `Sec-Fetch-Site: same-origin` を確認する。Bearer認証やWebユーザー権限の代わりにはしない。明示された不正Originは引き続き拒否する。

rollbackは `WEB_API_BROWSER_ENABLED=false` でSiteを再配備する。既に開かれた画面や保持中の旧bundleが新経路を使うため、RouteとWorkerの対応はすぐには削除しない。Site配備時は上記のHTMLキャッシュ停止・旧asset保持・復旧手順を使う。これらの変数を指定しなければ従来の経路を維持する。

```powershell
npm run site:routing:check
npm run build
npm test
```

ローカルのVite originではhost-based rewriteは発生しないため、`/lp/`、`/next/all-for-adhd/`、`/next/relay-forge/`を直接確認します。Cloudflare反映後は、次の4つをブラウザまたはcurlで確認します。

- `guilduo.com/`がLP本文と`https://guilduo.com/`のcanonicalを返す
- `guilduo.com/lp/en/`が英語LPを返す
- `app.guilduo.com/`がAll for ADHDを返し、アドレスバーが`/next/all-for-adhd/`へ変わらない
- `app.guilduo.com/next/relay-forge/`がcompatibility pathとして引き続き開ける

上記のroutingとactive deploymentは本番で確認済みです。今後Siteを更新するときも、同じactive deploymentへdist全体を公開し、host ruleを変更せずに`guilduo.com/`、`app.guilduo.com/`、英語LP、compatibility path、assetsの相対解決を確認します。`www`のapex redirectは別Ruleであり、DNSが有効になるまで`WAITING FOR DNS`として扱います。

## 2026-09-06 LPv2.1 adoption

公式入口`/lp/`・`/lp/en/`の内容をLPv2.1へ変更。Cloudflareのrewrite先、Appwrite Site、Web Appの入口は従来どおり。`/lpv2/`・`/lpv2-1/`はnoindexの比較用URLとして残す。共有する体験コードは`lpv2/`、追加モーションは`lpv2-1/`で管理する。

## 配備後の旧HTML起動検証

保持処理は配備直前の `/next/relay-forge/` の公開HTMLを `/deployment-check/previous-shell.html` に保存する。変更は検索除外用の `noindex,nofollow` metaだけで、script・stylesheet・リンクの解決先が元と一致しないHTMLは拒否する。検証用URLを新規ユーザーへ案内しない。ユーザーデータや認証情報は含まない。メタデータJSONに取得時刻と元HTML・検証HTMLのSHA-256を記録する。

upload前のarchive検査は、実際のtarに含まれる検証HTMLが、その時点で公開中のHTMLと一致することを確認する。欠落・改変・別のHTMLへの差し替え・古い配備への巻き戻しは失敗させる。検証ページは毎回、直前のHTMLに置き換える。参照先assetは従来どおり48時間保持する。

2026-10-12のreceipt v2では、Cloudflare JSDが挿入する既知のrequest Ray IDとbase64の10桁timestampだけを比較時に正規化する。元HTMLのSHAはこの比較用表現、検証HTMLのSHAは保存した実bytesから計算する。検証HTMLには元のsecurity scriptをそのまま残す。その他のHTML・script本文・loader URL・assetは完全一致を要求し、未知形状や不正timestampは拒否する。v1 receiptは従来のraw SHAと完全一致で読み続ける。security ruleやキャッシュガードを解除するための例外ではない。

Site配備後、ログイン済みブラウザでこのURLを新規navigationとして開き、旧scriptが200・正しいMIMEで読み込まれること、認証済みCommandとQuest一覧が描画されることを確認する。必要なら現在の正式rootへ戻り、同じデータと新bundleの起動も比較する。書き込みは不要。元HTMLとの差分検査やassetのhash一致だけではこの起動確認を代替しない。

**この仕組みの追加だけではTTL/SWRを変更しない。** 本番で旧HTMLの起動を確認してから、保持48時間を超えないキャッシュ期間を個別に評価する。配備時の両キャッシュルール停止・DYNAMIC/BYPASS確認・起動検証・240秒経過の手順は、設定変更を文書化するまで維持する。

## 2026-09-21 current cache policy after old-shell startup verification

PR #41のSite配備run `35529717689`（main `89580b9562bbc3ca86e266b7f41f010975ffd25d`）後に、旧HTMLを検証用URLから新規navigationとして開いた。旧 `relayForge-W-qZEHbT.js` とCSSは200・正しいMIMEで取得でき、認証済みCommandとQuest一覧（16件、アーカイブ69件）が描画された。例外なし。正式rootでは新 `relayForge-DojrYnmJ.js` の起動も確認。旧76 asset全件のサイズ・SHA-256・MIME一致、元HTMLと検証HTMLのhash一致も確認した。

この検証を根拠に、公開HTMLのCache Response Ruleで **Cloudflare onlyのstale-while-revalidateを120秒から3600秒へ変更**した。max-ageは120秒、元のブラウザ向け `public, max-age=0, must-revalidate` と対象条件は維持する。鮮度2分を超えたHTMLを最大1時間、配信元で更新しながら返せるようにする。個人データ・API応答はキャッシュしない。仕様は [CloudflareのCache Response Rules](https://developers.cloudflare.com/cache/how-to/cache-response-rules/settings/) を参照。

以後はこの節を現行契約とし、上の120/120秒・最大240秒という記録は変更前の履歴として扱う。最大のHTML保持は3720秒で、旧assetの48時間保持より短い。配備時は引き続き両ルール停止・DYNAMIC/BYPASS確認・保持付きarchive検査を必須とする。復旧条件は新旧HTMLのGUI起動と旧asset保持の確認であり、240秒を待つだけでは代替できない。従来の240秒の停止時間も当面維持するが、長く残る旧HTMLの安全性は検証済みasset保持で担保する。

旧asset保持の検査に失敗した場合はuploadを停止し、旧archiveを直接配備しない。保持を保証できない緊急rollbackではキャッシュ両ルールを停止したまま復旧する。元設定へ戻すときはCloudflare onlyのstale-while-revalidateを120秒へ戻す。長い猶予で保存済みのHTMLは直ちに消えないため、保持を削除する理由にはしない。

## 2026-10-22 Web AppをAll for ADHDへ切り替える手順

オーナーが手作業で行う。順序を守り、rewriteより先にdeploymentを確認する。

1. `main`を通常どおりAppwrite Siteへ配備し、generated domainで`/next/all-for-adhd/`が開くことを確認する（`npm run build`の`dist/next/all-for-adhd/`を含むdist全体）。
2. Cloudflare Cache Rule `Guilduo public app shell`の条件のpath集合に`"/next/all-for-adhd/"`を加える：`http.request.uri.path in {"/" "/next/relay-forge/" "/next/all-for-adhd/"}`。
3. URL Rewrite `Guilduo app root to Relay Forge`のrewrite pathを`/next/all-for-adhd/`に変え、名前を`Guilduo app root to Web App`にする（`site-routing.ts`の`CLOUDFLARE_SITE_REWRITE_RULES`と一致させる）。
4. `app.guilduo.com/`のキャッシュをpurgeする（SWR 3600秒のため、purgeしないと最大1時間Relay Forgeが返る）。
5. 上の確認リストで`app.guilduo.com/`がAll for ADHDを返し、`/next/relay-forge/`が引き続き開けることを確かめる。

rollback：手順3のrewrite pathを`/next/relay-forge/`へ戻し、手順4と同じpurgeを行う。
