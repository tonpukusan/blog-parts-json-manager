import { isValidJan, isValidAsin } from "./affiliate_urls.js";

/** category選択肢（fashion-belt正式追加済み。otherは将来用） */
export const CATEGORIES = [
  "fishing-lure", "fishing-gear", "fishing-reel", "fishing-rod",
  "electronics", "fishing-line", "fishing-wear", "home-daily",
  "fashion-bag-accessory", "fishing-hook-rig", "fashion-clothing",
  "fashion-shoes", "fashion-belt", "other"
];

/** AI下書き判定（status: "ai-draft"。キー無し＝通常パーツ） */
export function isAiDraft(data) {
  return data?.status === "ai-draft";
}

/**
 * 空配列キー（jans/asins/needsReview/tags）を削除してキー省略形に正規化する。
 * 既存データに "jans": [] 等が残っていても編集・保存できるようにするための防御。
 * 空は空のまま扱い、値は補わない。
 */
export function stripEmptyArrayKeys(data) {
  if (!data || typeof data !== "object") return data;
  for (const key of ["jans", "asins", "needsReview", "tags"]) {
    if (Array.isArray(data[key]) && data[key].length === 0) delete data[key];
  }
  return data;
}

export function validateKattene(data) {
  const errs = [];
  if (!data.title) errs.push("title が必須です");
  // AI下書きの間だけ imgUrl 空を許容する（画像未設定のまま量産し、後から埋める運用）
  if (!data.imgUrl && !isAiDraft(data)) errs.push("imgUrl が必須です");
  if (data.status !== undefined && data.status !== "ai-draft") {
    errs.push('status は "ai-draft" のみ許容されます（通常パーツはキー自体を省略）');
  }
  if (data.needsReview !== undefined) {
    if (!Array.isArray(data.needsReview)
        || data.needsReview.some((t) => typeof t !== "string" || !t.trim())) {
      errs.push("needsReview は空でない文字列の配列で入力してください（空の場合はキー自体を省略）");
    }
  }
  if (!data.aUrl) errs.push("aUrl が必須です");
  if (data.btnStyle && !["__one","__two","__three","__four","__five"].includes(data.btnStyle)) {
    errs.push("btnStyle が許容値ではありません");
  }
  if (data.category !== undefined && data.category !== null && data.category !== ""
      && !CATEGORIES.includes(data.category)) {
    errs.push("category が許容値ではありません");
  }
  if (data.tags !== undefined) {
    if (!Array.isArray(data.tags) || data.tags.some((t) => typeof t !== "string" || !t.trim())) {
      errs.push("tags は空でない文字列の配列で入力してください");
    } else if (new Set(data.tags).size !== data.tags.length) {
      errs.push("tags に重複があります");
    }
  }
  if (data.jans !== undefined) {
    // jans は任意項目。既存パーツはキー無し＝空。空配列が残っていてもエラーにせず、
    // 保存時に stripEmptyArrayKeys でキー自体を省略する。
    if (!Array.isArray(data.jans)
        || data.jans.some((j) => typeof j !== "string" || !isValidJan(j))) {
      errs.push("jans はチェックデジットの正しいJANコード文字列の配列で入力してください（空の場合はキー自体を省略）");
    } else if (new Set(data.jans).size !== data.jans.length) {
      errs.push("jans に重複があります");
    }
  }
  if (data.asins !== undefined) {
    // asins は任意項目（将来のCreators API画像取得用。先頭が代表ASIN）。
    // 既存パーツはキー無し＝空。空配列が残っていてもエラーにせず、
    // 保存時に stripEmptyArrayKeys でキー自体を省略する。
    if (!Array.isArray(data.asins)
        || data.asins.some((a) => typeof a !== "string" || !isValidAsin(a) || a !== a.toUpperCase())) {
      errs.push("asins は英数字10文字の大文字ASIN文字列の配列で入力してください（空の場合はキー自体を省略）");
    } else if (new Set(data.asins).size !== data.asins.length) {
      errs.push("asins に重複があります");
    }
  }
  // ショートリンク拡張（2027-01-02）: ホスト限定・発行日必須/形式/未来日付・照合用必須。
  // 照合不一致（aShortSourceAsin が asins に無い）と楽天10年期限は警告相当のため
  // ここではエラーにしない（blog-parts の validate_products.py が警告として出す）。
  const SHORTLINK_FIELDS = [
    ["aShortUrl", "aShortIssuedAt", "aShortSourceAsin", "link.amazon"],
    ["rShortUrl", "rShortIssuedAt", "rShortSourceUrl", "a.r10.to"],
    ["yShortUrl", "yShortIssuedAt", "yShortSourceUrl", "yahoo.jp"],
  ];
  for (const [urlKey, issuedKey, sourceKey, host] of SHORTLINK_FIELDS) {
    const v = data[urlKey];
    if (v === undefined || v === null || v === "") {
      if (data[issuedKey] || data[sourceKey]) {
        errs.push(`${urlKey} が空の場合は ${issuedKey} / ${sourceKey} も空にしてください（キー自体を省略）`);
      }
      continue;
    }
    if (typeof v !== "string" || !new RegExp(`^https://${host.replace(/\./g, "\\.")}/[^\\s/]+/?$`).test(v.trim())) {
      errs.push(`${urlKey} は https://${host}/ 形式のみ許容されます`);
    }
    const issued = data[issuedKey];
    if (!issued || !isValidDateString(issued)) {
      errs.push(`${urlKey} がある場合は ${issuedKey}（YYYY-MM-DD）が必須です`);
    } else if (issued > todayString()) {
      errs.push(`${issuedKey} が未来日付です`);
    }
    if (!data[sourceKey] || !String(data[sourceKey]).trim()) {
      errs.push(`${urlKey} がある場合は ${sourceKey}（発行時点の控え）が必須です`);
    }
  }
  for (const key of ["aUrl", "yUrl", "rUrl"]) {
    const v = data[key];
    if (typeof v === "string" && /^https?:\/\/(link\.amazon|a\.r10\.to|yahoo\.jp)\//.test(v.trim())) {
      errs.push(`${key} にショートリンクを入れないでください（専用フィールドに保管）`);
    }
  }
  for (const key of ["updatedAt", "checkedAt"]) {
    const v = data[key];
    if (v !== undefined && v !== null && v !== "" && !isValidDateString(v)) {
      errs.push(`${key} は YYYY-MM-DD 形式で入力してください`);
    }
  }
  return errs;
}

export function isValidDateString(v) {
  if (typeof v !== "string") return false;
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

export function todayString() {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

export const DEFAULT_FILENAME = "new_item.json";

/** 新規作成時のファイル名チェック。問題があればエラーメッセージ配列を返す */
export function validateFilename(rawName) {
  const errs = [];
  const name = String(rawName ?? "").trim();
  if (!name) {
    errs.push("ファイル名が空です");
    return errs;
  }
  const withExt = name.endsWith(".json") ? name : name + ".json";
  if (withExt === DEFAULT_FILENAME) {
    errs.push(`ファイル名がデフォルト（${DEFAULT_FILENAME}）のままです。商品が分かる名前に変更してください`);
  }
  if (!/^[a-z0-9][a-z0-9_-]*\.json$/.test(withExt)) {
    errs.push("ファイル名は英小文字・数字・_・- のみで、.json 拡張子にしてください（例: shimano_exsence_genos_s96m_rf.json）");
  }
  return errs;
}
