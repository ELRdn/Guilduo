---
version: alpha
name: Guilduo Focus Refined
description: 仕事を任せる人とAI、判断、共同作業と記憶をつなぐワークスペース
colors:
  primary: '#dfc38b'
  dark-bg: '#151719'
  dark-sidebar: '#101214'
  dark-inbox: '#131517'
  dark-raised: '#1d2023'
  dark-inset: '#111315'
  dark-lift: '#24272b'
  dark-hover: '#222528'
  dark-selected: '#292721'
  dark-line: '#2a2d30'
  dark-stroke: '#3b4044'
  dark-ink: '#f0f1f2'
  dark-txt: '#d1d4d7'
  dark-muted: '#a0a6ad'
  dark-gold: '#dfc38b'
  dark-button: '#dec087'
  dark-buttonink: '#221c11'
  dark-tint: '#352f22'
  dark-mark: '#e2c28a'
  dark-red: '#fda69b'
  dark-blue: '#aac9f7'
  dark-peach: '#f4b596'
  dark-lilac: '#c8b9f6'
  dark-softblue: '#24344a'
  dark-softpeach: '#402e28'
  dark-softlilac: '#342d47'
  dark-focus: '#efd397'
  light-bg: '#fff'
  light-sidebar: '#f5f5f3'
  light-inbox: '#fcfcfb'
  light-raised: '#fff'
  light-inset: '#f3f4f5'
  light-lift: '#ecefed'
  light-hover: '#ecedeb'
  light-selected: '#f3eee3'
  light-line: '#dfe2e2'
  light-stroke: '#c7cacf'
  light-ink: '#191d20'
  light-txt: '#333b41'
  light-muted: '#59616a'
  light-gold: '#795816'
  light-button: '#2f2a21'
  light-buttonink: '#ffe3ab'
  light-tint: '#f6ecd4'
  light-mark: '#8c6921'
  light-red: '#a54333'
  light-blue: '#284f8b'
  light-peach: '#8c4222'
  light-lilac: '#634d9d'
  light-softblue: '#e4effe'
  light-softpeach: '#f9e7de'
  light-softlilac: '#edeafa'
  light-focus: '#8d671b'
typography:
  body:
    fontFamily: Inter, "Segoe UI Variable Text", "Segoe UI", "Noto Sans JP", "Hiragino Sans", "Yu Gothic UI", sans-serif
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.65
  headline:
    fontSize: 26.64px
    fontWeight: 620
    lineHeight: 1.45
    letterSpacing: -0.025em
  title:
    fontSize: 17px
    fontWeight: 620
    lineHeight: 1.5
  label:
    fontSize: 12px
    fontWeight: 550
  mobile-field:
    fontSize: 16px
rounded:
  key: 4px
  pill: 5px
  button: 6px
  row: 7px
  panel: 9px
  sheet: 11px
  dialog: 12px
spacing:
  icon: 4px
  tight: 6px
  base: 8px
  inset: 12px
  gutter: 16px
  section: 20px
  wide: 24px
components:
  brand:
    backgroundColor: '{colors.dark-bg}'
    textColor: '{colors.primary}'
  dark-surface:
    backgroundColor: '{colors.dark-bg}'
    textColor: '{colors.dark-txt}'
  dark-rail:
    backgroundColor: '{colors.dark-sidebar}'
    textColor: '{colors.dark-ink}'
  dark-queue:
    backgroundColor: '{colors.dark-inbox}'
    textColor: '{colors.dark-muted}'
  dark-dialog:
    backgroundColor: '{colors.dark-raised}'
    textColor: '{colors.dark-ink}'
  dark-field:
    backgroundColor: '{colors.dark-inset}'
    textColor: '{colors.dark-txt}'
  dark-menu:
    backgroundColor: '{colors.dark-lift}'
    textColor: '{colors.dark-txt}'
  dark-hover:
    backgroundColor: '{colors.dark-hover}'
    textColor: '{colors.dark-ink}'
  dark-current:
    backgroundColor: '{colors.dark-selected}'
    textColor: '{colors.dark-gold}'
  dark-rule:
    backgroundColor: '{colors.dark-line}'
    textColor: '{colors.dark-muted}'
  dark-border:
    backgroundColor: '{colors.dark-stroke}'
    textColor: '{colors.dark-ink}'
  dark-action:
    backgroundColor: '{colors.dark-button}'
    textColor: '{colors.dark-buttonink}'
  dark-notice:
    backgroundColor: '{colors.dark-tint}'
    textColor: '{colors.dark-gold}'
  dark-brand-mark:
    backgroundColor: '{colors.dark-bg}'
    textColor: '{colors.dark-mark}'
  dark-negative:
    backgroundColor: '{colors.dark-bg}'
    textColor: '{colors.dark-red}'
  dark-developer:
    backgroundColor: '{colors.dark-softblue}'
    textColor: '{colors.dark-blue}'
  dark-reviewer:
    backgroundColor: '{colors.dark-softpeach}'
    textColor: '{colors.dark-peach}'
  dark-researcher:
    backgroundColor: '{colors.dark-softlilac}'
    textColor: '{colors.dark-lilac}'
  dark-focus:
    backgroundColor: '{colors.dark-bg}'
    textColor: '{colors.dark-focus}'
  light-surface:
    backgroundColor: '{colors.light-bg}'
    textColor: '{colors.light-txt}'
  light-rail:
    backgroundColor: '{colors.light-sidebar}'
    textColor: '{colors.light-ink}'
  light-queue:
    backgroundColor: '{colors.light-inbox}'
    textColor: '{colors.light-muted}'
  light-dialog:
    backgroundColor: '{colors.light-raised}'
    textColor: '{colors.light-ink}'
  light-field:
    backgroundColor: '{colors.light-inset}'
    textColor: '{colors.light-txt}'
  light-menu:
    backgroundColor: '{colors.light-lift}'
    textColor: '{colors.light-txt}'
  light-hover:
    backgroundColor: '{colors.light-hover}'
    textColor: '{colors.light-ink}'
  light-current:
    backgroundColor: '{colors.light-selected}'
    textColor: '{colors.light-gold}'
  light-rule:
    backgroundColor: '{colors.light-line}'
    textColor: '{colors.light-muted}'
  light-border:
    backgroundColor: '{colors.light-stroke}'
    textColor: '{colors.light-ink}'
  light-action:
    backgroundColor: '{colors.light-button}'
    textColor: '{colors.light-buttonink}'
  light-notice:
    backgroundColor: '{colors.light-tint}'
    textColor: '{colors.light-gold}'
  light-brand-mark:
    backgroundColor: '{colors.light-bg}'
    textColor: '{colors.light-mark}'
  light-negative:
    backgroundColor: '{colors.light-bg}'
    textColor: '{colors.light-red}'
  light-developer:
    backgroundColor: '{colors.light-softblue}'
    textColor: '{colors.light-blue}'
  light-reviewer:
    backgroundColor: '{colors.light-softpeach}'
    textColor: '{colors.light-peach}'
  light-researcher:
    backgroundColor: '{colors.light-softlilac}'
    textColor: '{colors.light-lilac}'
  light-focus:
    backgroundColor: '{colors.light-bg}'
    textColor: '{colors.light-focus}'
  button-primary:
    backgroundColor: '{colors.dark-button}'
    textColor: '{colors.dark-buttonink}'
    rounded: '{rounded.button}'
    padding: 7px 15px
  button-secondary:
    backgroundColor: '{colors.dark-raised}'
    textColor: '{colors.dark-txt}'
    rounded: '{rounded.button}'
    padding: 7px 15px
  input:
    backgroundColor: '{colors.dark-inset}'
    textColor: '{colors.dark-txt}'
    rounded: '{rounded.button}'
    padding: 9px 12px
  nav-current:
    backgroundColor: '{colors.dark-tint}'
    textColor: '{colors.dark-gold}'
    rounded: '{rounded.button}'
    padding: 8px 11px
  notice:
    backgroundColor: '{colors.dark-tint}'
    textColor: '{colors.dark-gold}'
    rounded: '{rounded.pill}'
    padding: 2px 8px
  queue-current:
    backgroundColor: '{colors.dark-selected}'
    textColor: '{colors.dark-txt}'
    rounded: '{rounded.row}'
    padding: 12px 13px 13px
---

# Guilduo Focus 改良版の仕様

承認された Focus Refined の標準表示。色と配置を引き継ぎ、認証済みのデータを表示する。サービスごとの機能の利用可否は接続先で判断する。

## 朝、確認が必要な仕事から始める

ホームから判断待ちの依頼に進める。左に依頼と予定、右に担当と作業報告を置く。同じ依頼を両方に並べない。日付だけで進捗を推測せず、時刻のない期限は「期限」と明示する。未読、保留、回答下書き、回答済み、作業中、レビュー待ち、受領、完了を区別する。代理の承認は行わない。

## 操作の一貫性

最初のQuestはタイトルと追加操作を同じ幅の中にまとめ、狭い画面では縦に並べる。作成前に別の画面に移っても、このタブに下書きを保持する。チャンネルがないときは作成方法を示し、検索やスレッドなど会話の存在を前提にした操作はチャンネルを開いた後に表示する。初回の作成ボタンは高さ44px以上を保つ。

| 場面 | 仕様 |
|---|---|
| 共通ナビ | ホーム、受信トレイ、Quest、チャット、Relay Memory、保存済み、カレンダー、個人メモ、その他の順序を維持。下にプロジェクトとAI、最下部に設定と本人の情報を置く。 |
| スマホ | 幅800px以下で高さ500px以上の主画面に下部ナビを表示。依頼への回答、スレッド、編集、画面の高さが縮むキーボード入力を優先。横向きの低い画面では上部から移動できる。 |
| チャット | スマホで「≡」は全体メニュー、チャンネル名は会話一覧。@候補と絵文字は入力欄や対象投稿の近くに出す。送信中に触れているコントロールがフォーカスを失っただけではナビを移動させない。 |
| 戻る操作 | 直前の画面の履歴とスクロール位置を使う。単独で詳細を開いたときは上位の一覧を戻り先とする。URLやブラウザの履歴には下書き本文や共有内容を書き込まない。 |
| 検索 | 設定と「すべての機能」に専用の検索欄を置く。全体検索では仕事、会話、メンバー、記憶、画面を選ぶ。個人メモの全文は個人メモ内で探す。 |
| Quest | PCはタイトル、状態、担当、期限・予定、見積もりを整列。小さい画面ではタイトルと補助行に集約し、担当などの条件は必要なときだけ展開する。 |
| カレンダー | 同じ仕事に同日の予定と期限があればひとつに集約し、期限情報を残す。幅1390px以上では月間表示と選択日の内訳を左右に配置する。 |
| 設定 | 未保存の入力を対象フォームごとに保持する。入力エラーは該当欄に表示する。即時反映の外観と保存が必要な項目を分ける。 |
| 登録 | 名前と役割、プロバイダーとモデル、権限と対象範囲を関連付けて表示。役割候補が変えるのは役割とアイコン、識別色のみ。登録直後は未接続。初期権限は閲覧のみ。 |
| 接続 | 対象AIを先に示す。選択した権限とAPIスコープ、接続側の許可が重なる範囲を確認できる。手動で狭めたAPIスコープを勝手に広げない。 |
| 記憶 | 同じ記録の最新版をQuest詳細と関連タブから参照できる。個人メモは確認した抜粋と読み手を明示し、後から元の本文を変えても共有版は変えない。 |

## 表示と入力

配色は冒頭のダーク26色とライト26色。`primary` はダークのゴールドと同じ色を指す。見出しの寸法は幅1,440pxでの代表値で、実装は `clamp(22px, 1.85vw, 30px)` とする。ゴールドは選択中の場所、判断待ち、主要な操作を中心に使う。本文は14pxを基本とし、スマホの文字入力は16px。日本語の見出しは文字間を詰めず、時刻や金額には桁幅のそろう数字を使う。タッチ時の主要操作は高さ44pxを基準にする。チェック状態や権限は形と文字でも示す。通常の色変化は130ms、テーマ切り替えは文字と面を同じ描画で更新する。OSの視差効果軽減とアプリ側の設定を優先する。



## 接続後の動作

- 画面の読み込みに失敗したときは再試行と従来画面への切り替えを示す。Focus固有のAPIが停止していても、読み込めた仕事は残す。サンプルのデータを差し込まない。
- 通知は本人の未読メンションと確認依頼を分ける。投稿が増えても宛先を保持し、検索、フィルター、プレビューで件数を減らさない。回答入力中は通知でチェック欄を覆わない。
- Androidの横向きでキーボードにより残りの高さが小さくなった場合も、同じ入力欄と選択範囲を使い、送信、宛先候補、閉じる操作に届くようにする。
- 対象プロジェクトの指定後は実際に許可できる操作だけを表示する。権限や参加者を保存するときは適用範囲を確認する。別の画面で内容が更新されたら新しい設定の確認を促し、上書きしない。
- 人間の確認、審査の取消、担当変更、外部への共有などの意思決定はフォーカスを管理するダイアログで行う。本文と同時に操作する絵文字や宛先の選択は近接したポップアップで行う。
- 通知は端末の許可とアカウントの設定を分ける。端末が未対応でも通知内容は編集できる。通知を許可したときは、フォームの下書きを「保存する」まで反映しない。
- ほかの端末の変更を反映するときも、入力中の検索、回答、確認ダイアログを保護する。非表示の画面では更新を問い合わせない。
- 編集後は元の詳細画面へ戻す。「戻る」を一度押せば、その詳細を開いた一覧へ戻れる。同じ画面を連続して履歴に積まない。
- 別端末で作った初回チャンネルを検知し、同名の共有チャンネルやAIが参加している会話を自分専用として扱わない。閉じたソフトキーボードはリアクション後に開き直さない。
- 画面の回転時はチャットの下書きと選択範囲を保ったまま、本文の折り返しに合わせて高さを再計算する。メンション候補が空の場合も説明と参加者設定を読めるようにする。
- チャンネルとスレッドを切り替えても、それぞれの下書きのカーソル位置と選択範囲を同じタブ内で復元する。送信や本文の消去で下書きがなくなったら、位置も破棄する。
- 作業時間はサーバーが確定した開始・停止結果を先に反映する。別端末の変更は表示中に計測状態の版を照合し、記録の手動編集中や確認中は更新を待つ。
- バックグラウンドからの復帰時に再取得が失敗したら、保存済みの仕事と再取得の案内を表示する。再取得が成功したら案内を閉じる。保存結果が不明な操作の警告は別に扱い、操作の自動再送はしない。

## デモと共有範囲

- サインイン前の入口にもFocusの明暗とゴールドを使う。デモの上部には高さ44pxの案内帯を置く。変更が残らないことを示し、「最初から」と「デモを終了」を常に同じ位置に置く。スマホではやり直しをアイコンと読み上げ名で示す。
- ソフトキーボード表示中は入力欄と確定操作を優先し、案内帯と下部ナビの高さを取り戻す。添付やメンションなどの操作は通常のFocusと同じ位置に表示する。
- Relay Memoryの一覧・作成・編集・保存確認では現在の閲覧範囲を示す。出典のチャンネルを特定できる場合は表示名を使う。記憶の削除と個人メモの共有停止を区別し、削除の対象と影響を確認する。
- 「開発者向け」にはMCP、Webhook、プラグインのタブを設ける。登録前に送信対象や要求権限を確認し、署名キーは登録直後に一度だけ表示する。

## 表示言語と権限の確認

- [アプリの対応言語](../../docs/app-localization.md)をサインイン前、設定、デモ、本文、操作名、通知に適用する。言語名は各言語の表記で示す。本人やAIが入力した本文の言語は変更しない。
- 仕事の識別に使う選択欄では、長い名前も番号も折り返して表示する。スマホはOSの選択メニューを使い、キーボード操作時は選択欄の外側にフォーカスを示す。
- MCPのスキルで機能名と要約を翻訳し、識別子と提供元の説明も確認できるようにする。OAuthの許可画面は同じ明暗の配色、44px以上の操作領域、許可する操作ごとの説明と権限名を使う。
