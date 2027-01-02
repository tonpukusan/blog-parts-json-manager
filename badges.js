// badges.js
// 一覧画面と編集画面で共有する状態バッジ生成。
// 表示条件が画面ごとにずれないよう、判定はここに一本化する。
import { detectAffiliateUrls } from "./normalize.js";

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
  }[m]));
}

export function checkedBadge(data) {
  const v = data?.checkedAt;
  if (!(typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v))) {
    return `<span class="badge badge-none">未確認（記録なし）</span>`;
  }
  const days = Math.floor((Date.now() - Date.parse(v + "T00:00:00")) / 86400000);
  const cls = days >= 365 ? "badge-old" : days >= 180 ? "badge-mid" : "badge-ok";
  return `<span class="badge ${cls}">確認 ${esc(v)}（${days}日前）</span>`;
}

/** category / tags バッジ（未分類は弱め警告） */
export function categoryBadges(data) {
  if (!data || data._error) return "";
  const parts = [];
  if (data.category) parts.push(`<span class="badge badge-cat">${esc(data.category)}</span>`);
  else parts.push(`<span class="badge badge-defect-weak">未分類</span>`);
  if (Array.isArray(data.tags)) {
    for (const t of data.tags) parts.push(`<span class="badge badge-tag">${esc(t)}</span>`);
  }
  return parts.join(" ");
}

/** AI下書きバッジ（needsReview件数付き） */
export function draftBadge(data) {
  if (data?.status !== "ai-draft") return "";
  const n = Array.isArray(data.needsReview) ? data.needsReview.length : 0;
  return `<span class="badge badge-draft">AI下書き${n ? `（要確認${n}件）` : ""}</span>`;
}

/** レコード属性バッジ: JAN/ASIN/URL有無/画像/表示形式/更新日などを一目で把握できるように */
export function attributeBadges(data) {
  if (!data || data._error) return "";
  const d = data;
  const parts = [];
  const badge = (cls, text) => parts.push(`<span class="badge ${cls}">${esc(text)}</span>`);
  const jans = Array.isArray(d.jans) ? d.jans.length : 0;
  badge(jans ? "badge-id-ok" : "badge-id-none", jans ? `JAN ${jans}件` : "JANなし");
  const asins = Array.isArray(d.asins) ? d.asins.length : 0;
  badge(asins ? "badge-id-ok" : "badge-id-none", asins ? `ASIN ${asins}件` : "ASINなし");
  const urlKind = (u) => {
    const v = String(u || "").trim();
    if (!v) return "なし";
    if (/\/(?:dp|gp\/product)\/[A-Z0-9]{10}/.test(v)) return "商品ページ";
    if (/[?&](?:k|jan)=/.test(v) || /\/search\//.test(v) || /search\?/.test(v)) return "検索";
    return "有";
  };
  badge(d.aUrl ? "badge-url-ok" : "badge-url-none", `Amazon:${urlKind(d.aUrl)}`);
  badge(d.yUrl ? "badge-url-ok" : "badge-url-none", `Yahoo:${urlKind(d.yUrl)}`);
  badge(d.rUrl ? "badge-url-ok" : "badge-url-none", `楽天:${urlKind(d.rUrl)}`);
  if (d.imgUrl) {
    const host = /media-amazon|ssl-images-amazon/.test(d.imgUrl) ? "Amazon画像"
      : /blogspot|googleusercontent/.test(d.imgUrl) ? "自前画像" : "外部画像";
    badge("badge-img", asins ? `${host}・API差替可` : host);
  } else {
    badge("badge-url-none", "画像なし");
  }
  if (d.btnStyle) badge("badge-attr", `ボタン${d.btnStyle.replace("__", "")}`);
  if (d.imgWidth) badge("badge-attr", `画像幅${d.imgWidth}`);
  if (d.desc) badge("badge-attr", `desc ${String(d.desc).length}字`);
  if (d.updatedAt) badge("badge-attr", `更新 ${d.updatedAt}`);
  if (Array.isArray(d.needsReview)) {
    for (const n of d.needsReview) badge("badge-draft", `要確認:${n}`);
  }
  return parts.join(" ");
}

/** 不備バッジ: 必須欠落は強め、任意欠落は弱め */
export function defectBadges(data) {
  if (!data || data._error) return "";
  const empty = (v) => v === undefined || v === null || String(v).trim() === "";
  const strong = [];
  const weak = [];
  if (empty(data.title)) strong.push("title空");
  if (empty(data.imgUrl)) {
    // AI下書きは画像未設定が前提なので弱め表示
    if (data.status === "ai-draft") weak.push("imgUrl空");
    else strong.push("imgUrl空");
  }
  if (empty(data.aUrl)) strong.push("aUrl空");
  if (empty(data.desc)) weak.push("desc空");
  if (empty(data.yUrl)) weak.push("yUrl空");
  if (empty(data.rUrl)) weak.push("rUrl空");
  // アフィリエイト化URLの可視化（設計ポリシー違反）
  for (const a of detectAffiliateUrls(data)) {
    if (a.field === "rUrl") strong.push("楽天短縮URL");
    else strong.push(`${a.field}アフィリ`);
  }
  return [
    ...strong.map((t) => `<span class="badge badge-defect-strong">${esc(t)}</span>`),
    ...weak.map((t) => `<span class="badge badge-defect-weak">${esc(t)}</span>`)
  ].join(" ");
}

/**
 * 編集画面用バッジ一式。一覧カードと同じ並び
 * （利用件数 → 確認日 → 分類 → AI下書き → 属性 → 不備）で返す。
 * usageHtml は usage.js の usageBadge() の結果（無ければ空文字）。
 */
export function editBadgesHtml(data, usageHtml = "") {
  return [
    usageHtml,
    checkedBadge(data),
    categoryBadges(data),
    draftBadge(data),
    attributeBadges(data),
    defectBadges(data),
  ].filter(Boolean).join(" ");
}
