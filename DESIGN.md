# JSONTool 設計ドキュメント

最終更新: 2027-01-03（現行コードを読み直して全面改稿）

この文書は、JSONTool（`blog-parts-json-manager`）の設計思想と現行仕様を、
将来の保守者（人間・AIを問わず）が誤解しないために残すもの。
コードと食い違う場合はコードが正。仕様を変えたらこの文書も直すこと。

## 1. 目的と位置づけ

- 別リポジトリ `blog-parts` の `products/*.json`（1商品1JSONの「商品パーツ」）を、
  安全・効率的に閲覧・編集・新規作成・削除するためのWebアプリ。
- GitHub Pagesで配信される静的サイト。ビルド工程なし、素のESモジュール。
- **秘密値（トークン・APIキー等）を一切持たない。** GitHub APIへの書き込みもしない。
  そのため誰でも開けるページだが、書き込みは後述のローカル保存経由でしか起きない。
- 保存経路は2つだけ:
  1. **PCへ保存（products）**: File System Access APIで、とんぷくのPC上の
     `C:\Repo\blog-parts\products` フォルダへ直接JSONを書き出す（Chrome/Edgeのみ）。
     フォルダハンドルはIndexedDBに保存され、初回だけ選択する。
  2. **JSONをダウンロード**: ブラウザのダウンロードとして1ファイル落とす。
- Gitへの反映はとんぷくの運用: 保存後に `update_manifest.ps1` を実行し、
  blog-partsをCommit/Pushする。逆に、index更新などのPRがマージされた場合は
  Pullのみでよい（Push不要）。
- 記事側への埋め込みは `<div class="kattene-parts" data-json="..."></div>` 形式
  （`template.js`）。描画はblog-parts側の `common.js` / `common.css` が担い、
  JSONToolのプレビューも同じ `common.js` を読み込んで実物に近い表示を出す。

## 2. データ方針（最重要）

### 2.1 ソースURLのみ保存する

- JSONの `aUrl` / `yUrl` / `rUrl` には**アフィリエイト変換前のソースURL**だけを入れる。
  Amazonタグ付与・楽天アフィリエイト化などはブログ描画側（common.js）が表示時に行う。
- 理由: 変換済みURLを保存すると、タグ変更・提携条件変更・二重変換の事故が起きる。
  ソースURLなら描画側の1箇所直せば全記事に効く。
- ツール側の防御:
  - `normalize.js` の `detectAffiliateUrls()` が、楽天アフィリエイトドメイン
    （`hb.afl.rakuten.co.jp` 等）やAmazonの `tag=` 等のパラメータ、Yahooの
    `sc_e=afvc...` / `vc_*` を検出する。保存前チェックでソースURLへの変換を提案し、
    変換できないものは警告する。
  - 「URL正規化」ボタンは、Amazon商品ページURLを `/dp/<ASIN>/` 形に短縮し、
    UTM・アフィリエイト系パラメータを除去する。検索URL（`/s?k=...`）は壊さない。
  - バッジでもアフィリエイト化URLを不備として赤表示する。
- ショートリンク（`link.amazon` / `a.r10.to` / `yahoo.jp`）は `aUrl` 等には入れず、
  専用フィールドに保管する（6章）。

### 2.2 必須項目と描画条件

- ブログ描画の最低条件は title ＋ いずれか1モールのURL。
- ただしJSONToolのバリデーション（`validate.js`）はそれより厳しく、
  `title`・`aUrl` を必須とし、`imgUrl` も原則必須とする。
  例外はAI下書き（3章）の間だけ `imgUrl` 空を許容すること。
- `btnStyle` は `__one`〜`__five` のいずれか。
- `category` は固定の選択肢（`validate.js` の `CATEGORIES`）から選ぶ。
  未分類のまま保存しようとすると確認ダイアログが出る。
  `tags` は自由な日本語タグ。既存にない新タグは表記ゆれ防止のため保存前に確認する。
- `jans` はチェックデジットの正しいJAN（EAN-13/EAN-8）文字列の配列。
  `asins` は英数字10文字の大文字ASINの配列で、先頭が代表ASIN
  （将来のCreators API画像取得用。保存時に `aUrl` が商品ページ形式で
  `asins` が空なら自動補完する）。
- **JAN/ASINを推測で入れない。** 分からないものは空のままにし、
  needsReviewに「JAN未公表」「ASIN未確認」等と書く（3章）。
  別番手のJAN/ASINを入れるのは、空より悪い誤りとして扱う。

### 2.3 空配列キーの正規化（2026-12-31）

- `jans` / `asins` / `needsReview` / `tags` が空のときは、
  `"jans": []` のような空配列を残さず、**キー自体を省略**するのが正規形。
- 経緯: 空配列が残ったパーツを編集画面で開くと、JAN欄を触っていないのに
  バリデーションエラーになり保存できなかった。
- 対策は二重:
  - データ側: 既存パーツの空配列キーを一括削除済み。
  - ツール側: `validate.js` の `stripEmptyArrayKeys()` を、編集画面の表示時・
    フォーム読み取り時（保存前）・保存前チェック時に通し、空配列が混ざっても
    編集・保存でき、保存結果はキー省略形になる。空配列自体はエラーにしない。
- 同様に、空欄の任意項目（`category`、`updatedAt`、`checkedAt`、ショートリンク系）は
  保存時にキーを削除する。`status` は `"ai-draft"` 以外の値を許さず、
  通常パーツはキー自体を省略する。

## 3. ai-draft / needsReview 運用

- AIが作成した未確認パーツは `status: "ai-draft"` を持ち、
  `needsReview`（文字列配列）に要確認事項を1件1行で持つ。
  例: 「desc要確認」「JAN未公表」「ASIN未確認」。
- AI下書きの間は `imgUrl` 空でも保存できる（画像未設定のまま量産し、後から埋める運用）。
  バッジでも imgUrl空は弱め警告になる。
- 編集画面上部にAI下書きバナーが出て、needsReviewの一覧と
  「確認完了にする」ボタンが表示される。押すと `status` / `needsReview` を削除し
  `checkedAt` を当日にする（保存で確定）。解除はとんぷくの確認が前提で、
  AIが勝手に解除してはならない。
- 一覧画面では状態フィルタ（AI下書きのみ／通常のみ）で絞り込める。

## 4. 画面構成

ルーティングはハッシュ方式（`app.js`）: `#/` 一覧、`#/edit?file=...` 編集、`#/new` 新規。
画面上部に常時、ローカル保存先フォルダの設定バーが出る。

### 4.1 一覧画面（`ui_list.js`）

- 全パーツをカード表示。初回は60件だけ描画し、スクロール（IntersectionObserver）や
  「もっと表示」で追加する。全件を一度にDOM化すると重いため。
- 絞り込み: ブランド（title先頭語）／category／ASIN有無／JAN有無／状態（ai-draft）／
  キーワード検索（title・file・desc・URL・tags・ASIN・JAN）。
  並び順: タイトル順／確認が古い順／更新が新しい順／利用が多い・少ない順。
- カードのボタン: 埋め込みタグコピー、編集、利用先記事確認、
  「今日確認済みにする」（一覧から直接 `checkedAt`/`updatedAt` を当日にしてローカル保存。
  保存先未設定なら編集画面へ誘導。誤クリック防止の確認あり）。
- ツールバーに商品索引・利用先索引の生成日時を表示し、鮮度が分かるようにしている。

### 4.2 編集画面（`ui_edit.js`）

項目はグループ枠（fieldset＋見出し）で区切る。モール枠は左辺に色アクセント。

1. **基本情報**: title、btnStyle、imgWidth、imgUrl
2. **JANから検索URLを生成**: 折りたたみパネル（5章）。3モール分を生成するので
   モール枠より前に置く
3. **Amazon**: aUrl、aShortUrl系、asins（＋「aUrlから抽出」ボタン）
4. **Yahoo!ショッピング**: yUrl、yShortUrl系
5. **楽天市場**: rUrl、rShortUrl系
6. **分類・説明・管理**: category、tags、desc、needsReview、updatedAt、checkedAt

- 上部に状態バッジ（4.3）、エラー表示、下部に操作ボタン群とプレビュー。
- URL欄の横の「開く」ボタンは入力値を新しいタブで開く（目視確認用）。
- プレビューはblog-partsの `common.js` の関数で描画し、
  アフィリエイト変換後の見え方を確認できる（変換結果はJSONには保存しない）。

### 4.3 バッジ（`badges.js`、2027-01-02共通化）

- 一覧カードと編集画面で**同じ生成ロジックを共有**し、表示条件を一致させる。
  条件を変えるときは `badges.js` の1箇所だけ直す。
- 並び: 利用件数（未使用含む）→ 確認日（未確認・経過日数、180日/365日で色分け）→
  category/tags（未分類は弱め警告）→ AI下書き（要確認件数）→ 属性
  （JAN/ASIN件数、モール別URL種別=商品ページ/検索/なし、画像有無と種別、
  ボタン形式、画像幅、desc字数、更新日、要確認項目）→ 不備
  （title空・imgUrl空・aUrl空・アフィリエイト化URLは赤、
  desc空・yUrl空・rUrl空は黄。ai-draftのimgUrl空は黄）。
- 編集画面では入力のたびに再描画され、不足を埋めるとバッジがその場で消える。

### 4.4 ファイル名の変更と削除

- ファイル名は編集画面で変更できる。PC保存時は新名で書き、旧ファイルを
  ローカルのproductsフォルダから削除する（リネーム）。
  ダウンロードの場合は新名で落とすだけで旧ファイルは消えない。
- **記事側の `data-json` 参照は自動書き換えされない。**
  リネーム・削除の確認ダイアログでは、利用先索引に基づく参照件数を表示して警告する
  （索引が読めていない場合はその旨も出す）。
  blog-parts側の `aliases.json`（旧名→新名の対応表）が表示側の保険になるが、
  それに頼らず記事参照も書き換えるのが原則。
- 削除は確認ダイアログでタイトル・ファイル名・利用件数を明示してから実行する。
  対象は編集中の元ファイルに固定され、画面上の未保存変更に影響されない。
  PushするまではGitHub上にファイルが残るため復元可能、という案内も出す。
- 新規作成時のファイル名は英小文字・数字・`_`・`-` のみ＋`.json`。
  デフォルト名 `new_item.json` のままでは保存できない。
  既存ファイル名と重なる場合は上書き確認を出す。

## 5. JANから検索URL生成（`affiliate_urls.js`）

JANコードから3モールの**ソース検索URL**を生成する純粋関数群。
規則は2026-12-17に実測検証済み（詳細はファイル冒頭コメント）。

- Amazon: ASINが分かれば `/dp/<ASIN>` 優先。無ければJANをパイプ区切りでOR検索
  （`/s?k=JAN1%7CJAN2`）。JANも無ければ商品名検索。
- 楽天市場: 複数JANは `+` で繋ぎ `?st=O`（詳細検索「いずれか」）で真のOR。
  文字列中の "OR" やパイプはORにならない。除外は `?nitem=語`。
- Yahoo!ショッピング: キーワード検索では複数JANのORができないため
  `?jan=<JANカンマ区切り>` を使う（単一JANでも有効）。
  JANが無い場合のみ商品名＋追加キーワード／除外語（`-語`）にフォールバック。
- パネル入力（JAN貼り付け、ASIN、追加キーワード、除外語）には `name` を付けず、
  フォーム読み取りでJSONに混入しないようにしている。`jans` の保存は明示的に行い、
  JAN欄を触っていない間は既存 `jans` を保持する（URLからの逆抽出分を勝手に保存しない）。
- 貼り付けテキストからは13桁/8桁の数字列を拾い、チェックデジットで
  有効／不正に振り分ける。不正候補は生成対象外で、保存前に警告する。
- 反映はモールごとにチェックボックスで選び、変更内容を確認してから行う。
  既存の `aUrl` が商品ページ形式のときは、上書き保護のため初期チェックを外す。
- 「aUrlから抽出」は `aUrl` のASINを `asins` の先頭（代表）に入れる。

## 6. ショートリンク系フィールド（2027-01-02）

モールごとに3点セットで保管する:

| モール | URL | 発行日 | 発行時点の控え |
|---|---|---|---|
| Amazon | `aShortUrl`（`link.amazon`） | `aShortIssuedAt` | `aShortSourceAsin` |
| Yahoo! | `yShortUrl`（`yahoo.jp`） | `yShortIssuedAt` | `yShortSourceUrl` |
| 楽天 | `rShortUrl`（`a.r10.to`） | `rShortIssuedAt` | `rShortSourceUrl` |

- 用途: Amazon分はモバイル表示のディープリンク用。Yahoo/楽天分は保管用で表示には使わない
  （編集画面ラベルに明記）。楽天分は発行後10年で成果対象外になるため発行日が重要。
- バリデーション: ホスト限定（`https://link.amazon/...` 形式のみ等）、
  発行日必須・`YYYY-MM-DD`・未来日付不可、控え必須。
  URLが空なら発行日・控えも空（キー省略）でなければならない。
- 控えとの照合不一致（例: `aShortSourceAsin` が `asins` に無い）と楽天10年期限は
  警告相当のため、JSONToolではエラーにせず、blog-parts側の検証
  （`validate_products.py`）が警告として出す。

## 7. 索引ファイル（このリポジトリ直下の生成物）

手で編集するものではなく、生成・更新の流れを理解して扱うこと。
生成スクリプト自体はこのリポジトリには無い。

### 7.1 `manifest.json`

- 形式: `{ baseUrl, files: [...] }`。`baseUrl` は
  `https://tonpukusan.github.io/blog-parts/products/`、`files` は全パーツのファイル名一覧。
- **ファイル一覧の正**。商品索引にあってもmanifestに無いファイルは表示されず、
  manifestにあって索引に無い分は個別fetchで補われる。
- 更新: とんぷくがPC保存後に `update_manifest.ps1` を実行する運用
  （保存・削除・リネーム後のアラートで案内される）。

### 7.2 `products-index.json`

- 形式: `{ generatedAt, baseUrl, count, items: [{ file, data }] }`。
  全パーツのデータを1ファイルに束ねた高速化索引。
- 起動時はこれを1回fetchして全件表示し、未収録分だけ個別fetchする。
  索引が無ければ従来の個別fetch（progressive）にフォールバックする。
  取得は `cache: "no-cache"`（再検証して未変更なら304再利用）。
- 中身は各パーツJSONのコピーなので、パーツを直しただけでは索引は古いままになる。
  一覧表示が実物とずれて見えたら、まず索引の生成日時（ツールバー表示）を疑うこと。
  更新は `update_manifest.ps1` 実行時、またはindex更新PRのマージ（その場合Pullのみ）。

### 7.3 `usage-index.json`

- 記事・固定ページ・テンプレートから各パーツが何件参照されているかの逆引き索引。
  主キーは `usage: { <file>: [{ blog, blogId, postId, title, url }] }`。
  ほかに `generatedAt`、`blogs`、総記事数・総参照数、
  カード（プロモカード等）用の `cardsRefs` / `cardsUsage` / `unusedCards`、
  参照先ファイルが無い `brokenRefs` / `brokenCardRefs` などを持つ。
- 生成: Blogger同期Apps Script（apps-script-sync）が週1回自動生成して
  このリポジトリにコミットする（`usage.js` 冒頭コメント）。
  索引が無くてもツールは壊れず、利用件数バッジが出ないだけ。
- 用途: 利用件数バッジ、利用先記事確認モーダル、リネーム・削除時の参照件数警告、
  利用件数順ソート。

## 8. ファイル構成と責務

| ファイル | 責務 |
|---|---|
| `index.html` | 入口。blog-partsの `common.css` / `common.js`（プレビュー用）を読み込む。ブログ側のコピー抑止をこの画面では無効化する小スクリプトを含む |
| `app.js` | 起動とハッシュルーティング、状態保持、保存先フォルダ設定バー、索引の読み込み順序 |
| `data_loader.js` | manifest・products-indexの取得、索引からのカード生成、個別fetchフォールバック |
| `ui_list.js` | 一覧画面（絞り込み・並び順・段階描画・カード操作） |
| `ui_edit.js` | 編集・新規画面（グループ枠フォーム、JANパネル配線、保存・削除・プレビュー） |
| `badges.js` | 一覧・編集共通の状態バッジ生成 |
| `validate.js` | 入力検証、category選択肢、ai-draft判定、空配列キー正規化、ファイル名検証 |
| `normalize.js` | URL正規化、アフィリエイト化URLの検出とソースURLへの変換 |
| `affiliate_urls.js` | JAN/ASINの検証・抽出、JANから3モール検索URL生成（純粋関数） |
| `fs_access.js` | File System Access APIでのローカル保存・削除、フォルダハンドルのIndexedDB保管 |
| `usage.js` | usage-indexの読み込み、利用件数バッジ、利用先記事確認モーダル、Blogger編集リンク生成 |
| `template.js` | 埋め込みタグ生成 |
| `clipboard.js` | クリップボードコピー（フォールバック付き） |
| `style.css` | 全画面のスタイル（バッジ、グループ枠、スマホ幅対応含む） |
| `manifest.json` / `products-index.json` / `usage-index.json` | 生成物（7章）。手編集しない |

## 9. Blogger編集リンクの authuser

- 利用先記事確認モーダルの「編集」リンクは
  `https://www.blogger.com/blog/post/edit/<blogId>/<postId>?authuser=tonpukusan@gmail.com`
  形式（`usage.js` の `BLOGGER_AUTHUSER`）。
- 理由: 日常使うChromeのGoogleアカウントと、Blogger管理用アカウントが分かれているため。
  `authuser` を付けないと、別アカウントで開いて編集できない・ブログが見えない事故になる。

## 10. やらないこと／制約

- 秘密値を持たない。GitHubへの直接書き込み、APIキーを使う機能は足さない。
  書き込みはローカルフォルダ保存とダウンロードのみで、Git反映はとんぷくの運用に委ねる。
- アフィリエイト変換URLをJSONに保存しない（2.1）。プレビューでの変換表示は可。
- 記事側 `data-json` 参照を自動書き換えしない（4.4）。やる場合は別途の
  一括書き換え作業（dry run・バックアップ付き）として設計する。
- JAN/ASIN・URL・画像を推測で補わない。分からないものは空＋needsReview。
- 未使用パーツを勝手に消さない。削除はとんぷくの判断で、確認ダイアログ経由のみ。
- 索引ファイル（7章）を手編集しない。再生成かindex更新PRで直す。
- バッジ条件を画面ごとに分岐させない。`badges.js` に一本化する。

## 11. 要確認（コードから確定できなかった点）

- `update_manifest.ps1` の実体と置き場所（このリポジトリには無い。
  manifestとproducts-indexの両方を更新する前提で書いている）。
- products-indexの更新が `update_manifest.ps1` 経由とindex更新PR経由の
  どちらが正規ルートか（両方の運用実績がある）。
- ショートリンクの表示側利用（Amazon分のモバイル表示）の実装はblog-parts側であり、
  このリポジトリからは確認できない。
