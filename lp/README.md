# Guilduo 公式LP

公式サイトの主操作は「チームを体験する」。調査をもとに書いた見出しを2案から選ぶと、開発担当の返事と書店の手紙が変わる。選んだ案で判断の理由を編集し、次の担当に見える内容をプレビューできる。入力を変えた場合は例文用の提案を表示しない。すべてページ内の例で、入力は送信せず保存もしない。実際の匿名デモは別のリンクから開く。

## 配信と開発

- 公開入口は [guilduo.com](https://guilduo.com/) 。日本語の配信元は `lp/index.html` 。ホスト側でルートだけを `/lp/` に書き換える。ローカルViteでは `/lp/` を直接開く。
- 英語、スペイン語、ブラジルポルトガル語、フランス語、ドイツ語、韓国語、中国語簡体字・繁体字、ロシア語は `/lp/{小文字の言語タグ}/` で配信する。タグとパスは [locales.ts](locales.ts) で管理する。Docsのリンク先はLPと同じ言語。活用例は日英で、ほかの言語から英語に移動する場合は (EN) を付ける。
- [Web App](https://app.guilduo.com/) は別ホスト。[匿名デモ](https://app.guilduo.com/?demo=1) にだけ `lang` を付ける。Focusは保存済みのアプリ言語を優先し、未選択の場合だけヒントを使用する。URLの言語で設定を保存しない。
- 接続先は `https://mcp.guilduo.com/mcp` 。ツール数はビルド対象の `api/mcp-tools.json` に従う。担当を選んでも外部AIは起動しない。デモは架空のデータで動作し、実際のAIやユーザーアカウントを使わない。
- 公開URLの変更前に [公開URLガイド](../docs/public-urls.md)、デザイン変更前に [DESIGN.md 第17節](../DESIGN.md) と [素材台帳](../design/ASSET_MANIFEST.md) を確認する。比較用の `lpv2`、`lpv2-1`、`lpv3` は独立して維持する。

## 編集

1. [copy](copy) の各言語のJSONを編集する。`hero` は2つの句で、チームを表す語句を `*…*` で囲む。HTMLは書かない。製品画面の表示順はホーム、確認依頼、チャット、Relay Memory。
   - `team.speakers` は開発・編集・リサーチの順。`team.choices` は「一節を読み返す」「自分だけの一冊」の順で、各案に表示テキスト・返事・手紙・理由・共有例をまとめる。アプリの匿名デモと人名・肩書・選択肢を合わせる。
   - `clients` はロゴ列と設定手順、`bookshop` は書店の切り替えと代替テキスト。`hero`、`team.headline`、`team.memoryTitle`、`final` はそれぞれ2句で組む。
2. ページの構造と入力検証は [render.ts](render.ts)、表示は [styles.css](styles.css)、操作は [main.ts](main.ts) で変更する。日本語と各言語の `index.html` は生成物なので直接修正しない。
3. リポジトリのルートで下記を実行する。変更したコピー・テンプレートと再生成したHTMLを一緒に扱う。整合性は `tests/lp-release.test.ts` で検査する。

```sh
node --import tsx tools/generate-lp.mts
npm run design:check
npm run check
npm test
npm run build
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
```

Nodeとnpm、リポジトリの通常のローカル設定が必要。公開用の設定値や認証情報を画像、ソース、検証記録に含めない。

## 画像と書体

- `assets/lp/team/` は採用版の平面イラストと夜の書店。3人の挿絵は1枚のシートの各区画をCSSで表示する。
- `assets/lp/clients/` はLobe Icons 1.107.0から使用する18ファイルとライセンス。ロゴは接続資料にリンクし、未確認の接続候補には印と注記を付ける。ホバーで停止し、一覧表示・キーボード操作・動きを減らす設定では動かさない。
- `assets/lp/focus/` の80枚はFocusのローカル匿名デモで撮影したもの。10言語にPCとスマホ各4枚。日時は撮影時に固定する。ヘッダーや画像の中に本物のアカウントが写っていないことを確認する。
- 見出しに M PLUS Rounded 1c Black のサブセットを使う。配布時は [SIL Open Font License 1.1](fonts/OFL.txt) を同梱する。コピーを更新したら新しい文字の太さとフォールバックを確認する。中国語と韓国語は端末の書体を使う。

Focusを含むビルドでデモ画面を再撮影する場合は、プレビューを起動して次を実行する。末尾に `ja` などのタグを付けると対象を絞れる。出力は該当のWebPに上書きされるため、確認後に再度ビルドする。

```sh
node --import tsx tools/capture-lp-focus.mts http://127.0.0.1:4173/next/all-for-adhd/
```

## ブラウザでの確認

別の端末で次を実行する。Chromeの場所は `QF_CHROME_PATH` で指定できる。URLにはプレビューのオリジンを渡す。

```sh
npm run lp:capture -- http://127.0.0.1:4173
npm run docs:verify -- http://127.0.0.1:4173
npm run solutions:verify -- http://127.0.0.1:4173
```

- `lp:capture` は `lp:verify` と同じ操作を検査し、全ケースを `.qa-artifacts/lp/` に保存する。成功ケースは `results.json` で確認する。外部リンク先では操作しない。クリップボードはテスト用に差し替える。
- PCとスマホで初見の見出し、メニュー、2通りの選択・返事と手紙、理由の編集と復元、共有例、デモ、4つのタブ、画面の拡大と閉じる操作、MCPロゴの移動と一覧、URLのコピー、FAQ、書店の昼夜切り替え、言語切り替え、ページ先頭への復帰を確認する。狭い幅、文字拡大、キーボード、動きを減らす設定、JavaScript無効時も確認する。デモへの言語引き継ぎはFocusと組み合わせて別途確認する。
- アクセス解析は既存の日英ページの許可リストと同意設定を維持する。任意の利用計測は設定が有効なときだけ表示する。アカウントへの関連付けにはアプリ側の同意も必要。デモには登録用の計測IDを渡さない。
- ローカルでの検証、公開配備、実機での確認はそれぞれ記録を分ける。
