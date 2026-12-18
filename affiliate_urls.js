// affiliate_urls.js
// JANコードからアフィリエイト元URL（検索URL）を生成する純粋関数群。
//
// 検証済みの検索規則（2026-12-17、シマノ 25エクスセンス 3番手で実測）:
// - Amazon : JANをパイプ区切りでOR検索できる。ASINが分かれば dp/ASIN を優先。
// - 楽天   : JANを "+" で繋ぎ、詳細検索「いずれか」の ?st=O を付けると真のOR。
//            文字列中の "OR" やパイプはORにならない。除外は -語 ではなく ?nitem=語。
// - Yahoo! : キーワード検索では複数JANのOR不可（スペース/パイプ/OR すべて0件）だが、
//            ?jan=<JANカンマ区切り> が真のORとして有効（98件=単一34+34+30と一致）。
//            単一JANでも jan= が有効。jan_code= は無視される。
//            JANが無い場合のみ商品名＋追加キーワード／除外語にフォールバック。
//
// 生成するのはアフィリエイト変換前の「元URL」のみ。
// Amazonタグ付与・楽天アフィリエイト化は表示側 (common.js) が行う。

function enc(s) {
  return encodeURIComponent(s).replace(/%20/g, "+");
}

/** JAN（EAN-13 / EAN-8）のチェックデジット検証 */
export function isValidJan(jan) {
  const s = String(jan ?? "").trim();
  if (!/^\d{13}$/.test(s) && !/^\d{8}$/.test(s)) return false;
  const digits = [...s].map(Number);
  const check = digits.pop();
  // EAN-13: 左から奇数位置×1、偶数位置×3 / EAN-8: 奇数位置×3、偶数位置×1
  const oddWeight = s.length === 13 ? 1 : 3;
  const sum = digits.reduce(
    (acc, d, i) => acc + d * (i % 2 === 0 ? oddWeight : 4 - oddWeight),
    0
  );
  return (10 - (sum % 10)) % 10 === check;
}

/**
 * 貼り付けテキスト（メーカー公式の表など）からJAN候補を抽出する。
 * 13桁/8桁の数字列を拾い、重複を除き、チェックデジットで振り分ける。
 * @returns {{valid: string[], invalid: string[]}}
 */
export function extractJans(text) {
  const normalized = String(text ?? "").replace(/[０-９]/g, (c) =>
    String.fromCharCode(c.charCodeAt(0) - 0xfee0)
  );
  const found = normalized.match(/(?<!\d)(?:\d{13}|\d{8})(?!\d)/g) || [];
  const valid = [];
  const invalid = [];
  for (const jan of found) {
    const bucket = isValidJan(jan) ? valid : invalid;
    if (!bucket.includes(jan)) bucket.push(jan);
  }
  return { valid, invalid };
}

/** Amazon URLからASINを取り出す（無ければ ""） */
export function extractAsin(url) {
  const m = String(url ?? "").match(/(?:dp|gp\/product)\/([A-Z0-9]{10})/i);
  return m ? m[1].toUpperCase() : "";
}

/** ASIN形式チェック（英数字10文字） */
export function isValidAsin(asin) {
  return /^[A-Z0-9]{10}$/.test(String(asin ?? "").trim().toUpperCase());
}

/**
 * ASIN欄の入力を解析する。1行1ASIN（カンマ・空白区切り可）。
 * Amazon商品URLを貼った場合はASIN部分を取り出す。
 * @returns {{valid: string[], invalid: string[], all: string[]}}
 *   all は入力順・重複除去済みで、不正な入力も含む（検証で弾くため保持する）。
 */
export function parseAsins(text) {
  const valid = [];
  const invalid = [];
  const all = [];
  for (const raw of String(text ?? "").split(/[\s,、]+/)) {
    const entry = raw.trim();
    if (!entry) continue;
    const asin = extractAsin(entry) || entry.toUpperCase();
    if (!all.includes(asin)) all.push(asin);
    const bucket = isValidAsin(asin) ? valid : invalid;
    if (!bucket.includes(asin)) bucket.push(asin);
  }
  return { valid, invalid, all };
}

/**
 * 既存の元URLからJANを逆抽出する（パネルの初期表示用）。
 * Amazon JANパイプ検索 / 楽天 ?st=O JAN検索 /
 * Yahoo ?jan=カンマ区切り・旧形式の単一JAN検索に対応。
 */
export function extractJansFromUrls({ aUrl = "", yUrl = "", rUrl = "" } = {}) {
  const jans = [];
  const add = (jan) => {
    if (isValidJan(jan) && !jans.includes(jan)) jans.push(jan);
  };

  try {
    const u = new URL(aUrl);
    const k = u.searchParams.get("k") || "";
    k.split("|").forEach((t) => add(t.trim()));
  } catch { /* URLでなければ無視 */ }

  try {
    const u = new URL(rUrl);
    const m = u.pathname.match(/\/search\/mall\/([^/]+)\/?/);
    if (m) decodeURIComponent(m[1]).split("+").forEach((t) => add(t.trim()));
  } catch { /* URLでなければ無視 */ }

  try {
    const u = new URL(yUrl);
    const janParam = u.searchParams.get("jan") || "";
    janParam.split(",").forEach((t) => add(t.trim()));
    const m = u.pathname.match(/\/search\/(\d{13}|\d{8})(?:\/|$)/);
    if (m) add(m[1]);
  } catch { /* URLでなければ無視 */ }

  return jans;
}

/**
 * 3モールの元URLを生成する。
 * @param {Object} input
 * @param {string[]} [input.jans]         番手ごとのJANコード一覧（検証済みのもの）
 * @param {string}   [input.asin]         Amazon ASIN（分かれば優先）
 * @param {string}   [input.name]         メーカー＋商品名（title欄の値）
 * @param {string}   [input.extraKeyword] JANが無い場合のYahoo用追加キーワード（商品種別。例: スピニングリール）
 * @param {string[]} [input.excludeWords] JANが無い場合の除外語（例: ["ジェノス","GENOS"]）
 * @returns {{aUrl: string, yUrl: string, rUrl: string}} 生成できない欄は ""
 */
export function generateAffiliateSearchUrls(input) {
  const jans = [...new Set((input.jans || []).map((j) => String(j).trim()).filter(isValidJan))];
  const asin = String(input.asin || "").trim().toUpperCase();
  const name = String(input.name || "").trim();
  const extraKeyword = String(input.extraKeyword || input.categoryWord || "").trim();
  const excludes = (input.excludeWords || []).map((w) => String(w).trim()).filter(Boolean);

  // --- Amazon ---
  let aUrl = "";
  if (/^[A-Z0-9]{10}$/.test(asin)) {
    aUrl = `https://www.amazon.co.jp/dp/${asin}`;
  } else if (jans.length > 0) {
    aUrl = `https://www.amazon.co.jp/s?k=${jans.join("%7C")}`;
  } else if (name) {
    aUrl = `https://www.amazon.co.jp/s?k=${enc(name)}`;
  }

  // --- 楽天市場 ---
  let rUrl = "";
  if (jans.length > 1) {
    rUrl = `https://search.rakuten.co.jp/search/mall/${jans.join("+")}/?st=O`;
  } else if (jans.length === 1) {
    rUrl = `https://search.rakuten.co.jp/search/mall/${jans[0]}/`;
  } else if (name) {
    rUrl = `https://search.rakuten.co.jp/search/mall/${enc(name)}/`;
    if (excludes.length > 0) {
      rUrl += `?nitem=${enc(excludes.join(" "))}`;
    }
  }

  // --- Yahoo!ショッピング ---
  let yUrl = "";
  if (jans.length > 0) {
    // ?jan= カンマ区切りが真のOR（単一JANでも有効）
    yUrl = `https://shopping.yahoo.co.jp/search?jan=${jans.join(",")}`;
  } else if (name && extraKeyword) {
    // 追加キーワード優先（検証例: 上位30件すべて対象リール本体）
    yUrl = `https://shopping.yahoo.co.jp/search/${enc(name + " " + extraKeyword)}/0/`;
  } else if (name) {
    const q = [name, ...excludes.map((w) => "-" + w)].join(" ");
    yUrl = `https://shopping.yahoo.co.jp/search/${enc(q)}/0/`;
  }

  return { aUrl, yUrl, rUrl };
}
