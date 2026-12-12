export function normalizeAmazonUrl(url) {
  if (!url) return url;

  try {
    const u = new URL(url);

    // Only touch Amazon domains
    if (!u.hostname.includes("amazon.")) return url;

    // Shorten only if ASIN exists in dp/ or gp/product/
    const m =
      u.pathname.match(/\/dp\/([A-Z0-9]{10})/i) ||
      u.pathname.match(/\/gp\/product\/([A-Z0-9]{10})/i);

    if (m) {
      const asin = m[1].toUpperCase();
      return `${u.protocol}//${u.hostname}/dp/${asin}/`;
    }

    // Search URLs like /s?k=... must be preserved
    return url;
  } catch {
    return url;
  }
}

export function normalizeUrlLite(url) {
  if (!url) return url;
  try {
    const u = new URL(url);
    // Remove common UTM parameters only (avoid breaking search urls)
    ["utm_source","utm_medium","utm_campaign","utm_term","utm_content"].forEach(k => u.searchParams.delete(k));
    return u.toString();
  } catch {
    return url;
  }
}

const AMAZON_AFFILIATE_PARAMS = ["tag", "linkCode", "creativeASIN", "ascsubtag", "camp", "creative"];

/** アフィリエイト系パラメータを除去したURLを返す（除去不要なら元のまま） */
export function stripAffiliateParams(url) {
  if (!url) return url;
  try {
    const u = new URL(url);
    AMAZON_AFFILIATE_PARAMS.forEach((k) => u.searchParams.delete(k));
    const scE = u.searchParams.get("sc_e") || "";
    if (scE.startsWith("afvc")) u.searchParams.delete("sc_e");
    [...u.searchParams.keys()]
      .filter((k) => k.startsWith("vc_"))
      .forEach((k) => u.searchParams.delete(k));
    return u.toString();
  } catch {
    return url;
  }
}

/**
 * アフィリエイト化されたURLを検出する。
 * 設計ポリシー: JSONにはソースURLのみを持ち、アフィリエイト化は表示時に行う。
 * 戻り値: [{ field, reason, fixed }]  fixed は変換後URL（変換不可なら null）
 */
export function detectAffiliateUrls(data) {
  const found = [];
  for (const field of ["aUrl", "yUrl", "rUrl"]) {
    const url = (data?.[field] || "").trim();
    if (!url) continue;
    let u;
    try { u = new URL(url); } catch { continue; }
    const host = u.hostname.toLowerCase();

    // 楽天アフィリエイトドメイン（短縮形式は遷移先が含まれず復元不可な場合がある）
    if (host === "hb.afl.rakuten.co.jp" || host.endsWith(".afl.rakuten.co.jp")) {
      const pc = u.searchParams.get("pc");
      found.push({
        field,
        reason: "楽天アフィリエイトURLになっています",
        fixed: pc ? pc : null
      });
      continue;
    }

    const hits = [];
    for (const k of AMAZON_AFFILIATE_PARAMS) {
      if (u.searchParams.has(k)) hits.push(k + "=");
    }
    const scE = u.searchParams.get("sc_e") || "";
    if (scE.startsWith("afvc")) hits.push("sc_e=afvc...");
    for (const k of u.searchParams.keys()) {
      if (k.startsWith("vc_")) hits.push(k + "=");
    }
    if (hits.length) {
      let fixed = stripAffiliateParams(url);
      if (field === "aUrl") fixed = normalizeAmazonUrl(fixed);
      found.push({
        field,
        reason: `アフィリエイト系パラメータ（${hits.join(", ")}）が含まれています`,
        fixed: fixed !== url ? fixed : null
      });
    }
  }
  return found;
}
