// ui_list.js (FULL REPLACE)
import { buildEmbedTag } from "./template.js";
import { copyText } from "./clipboard.js";
import { todayString, CATEGORIES } from "./validate.js";
import { detectAffiliateUrls } from "./normalize.js";
import { usageBadge, usageCount, showUsageModal } from "./usage.js";
import {
  isSupported as fsSupported,
  getProductsDirHandle,
  saveJsonToProducts
} from "./fs_access.js";

// 初回描画件数。全872件を一度にDOM化すると約2.7万要素・画像752枚の
// 読み込みが発生するため、先頭だけ描画しスクロールで追加する。
const LIST_PAGE_SIZE = 60;

/** HTML escape */
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
  }[m]));
}

/** Title prefix until first whitespace */
function brandKeyFromTitle(title) {
  const t = String(title ?? "").trim();
  if (!t) return "(none)";
  return t.split(/\s+/)[0];
}

/** Cache brand keys on state */
function ensureBrandCache(state) {
  if (state._brandCacheReady) return;

  (state.cards || []).forEach((c) => {
    if (!c) return;
    c.brandKey = brandKeyFromTitle(c.data?.title);
  });

  const keys = Array.from(
    new Set((state.cards || []).map((c) => c?.brandKey || "(none)"))
  );
  keys.sort((a, b) => String(a).localeCompare(String(b), "ja"));

  state.brandKeys = keys;

  // Draft vs Applied (search runs only on submit)
  if (typeof state.brandDraft !== "string") state.brandDraft = "";
  if (typeof state.qDraft !== "string") state.qDraft = "";
  if (typeof state.brandApplied !== "string") state.brandApplied = "";
  if (typeof state.qApplied !== "string") state.qApplied = "";

  state._brandCacheReady = true;
}

function kvLineNoCopy(label, value) {
  const v = value ?? "";
  return `
    <div class="kv">
      <div class="small">${esc(label)}</div>
      <pre>${esc(v)}</pre>
      <div></div>
    </div>
  `;
}

export function renderList(root, state) {
  ensureBrandCache(state);

  const loadingText = state.loading
    ? `読み込み中… ${state.loaded ?? 0} / ${state.total ?? 0}`
    : `読み込み完了 ${state.loaded ?? (state.cards?.length ?? 0)} / ${state.total ?? (state.cards?.length ?? 0)}`;

  root.innerHTML = `
    <div class="list-sticky">
    <div class="list-toolbar">
      <span class="pill small">${esc(loadingText)}</span>
      <span id="count" class="small"></span>
      <span class="small">${esc(indexInfoText(state))}</span>
    </div>

    <form id="searchForm" class="list-toolbar">
      <label class="small">ブランド：</label>
      <select id="brand">
        <option value="">（すべて）</option>
        ${(state.brandKeys || []).map((k) => `<option value="${esc(k)}">${esc(k)}</option>`).join("")}
      </select>

      <label class="small">category：</label>
      <select id="categoryFilter">
        <option value="">（すべて）</option>
        <option value="__none__">（未分類）</option>
        ${CATEGORIES.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}
      </select>

      <label class="small">ASIN：</label>
      <select id="asinFilter">
        <option value="">（すべて）</option>
        <option value="has">ASINあり</option>
        <option value="none">ASINなし</option>
      </select>

      <label class="small">JAN：</label>
      <select id="janFilter">
        <option value="">（すべて）</option>
        <option value="has">JANあり</option>
        <option value="none">JANなし</option>
      </select>

      <label class="small">状態：</label>
      <select id="statusFilter">
        <option value="">（すべて）</option>
        <option value="ai-draft">AI下書きのみ</option>
        <option value="normal">通常のみ</option>
      </select>

      <input id="q" class="q" placeholder="🔍 検索（title / file / desc / URL / tags / ASIN / JAN）" />

      <label class="small">並び順：</label>
      <select id="sortMode">
        <option value="title">タイトル順</option>
        <option value="checkedAsc">確認が古い順（未記録優先）</option>
        <option value="updatedDesc">更新が新しい順</option>
        <option value="usageDesc">利用が多い順</option>
        <option value="usageAsc">利用が少ない順（未使用優先）</option>
      </select>

      <button id="btnSearch" type="submit">検索</button>
      <button id="btnClear" type="button">クリア</button>
      <button id="btnNew" type="button">新規</button>
    </form>
    </div>

    ${state.loading ? `<div class="loading-box">JSONを取得しています。表示は随時更新されます。</div>` : ""}

    <div id="list"></div>
  `;

  const brandEl = root.querySelector("#brand");
  const qEl = root.querySelector("#q");

  // restore draft UI
  brandEl.value = state.brandDraft || "";
  qEl.value = state.qDraft || "";
  const sortEl = root.querySelector("#sortMode");
  sortEl.value = state.sortMode || "title";
  sortEl.addEventListener("change", (e) => {
    state.sortMode = e.target.value;
    applyFilterAndRender(root, state);
  });

  const asinEl = root.querySelector("#asinFilter");
  asinEl.value = state.asinApplied || "";
  asinEl.addEventListener("change", (e) => {
    state.asinApplied = e.target.value;
    applyFilterAndRender(root, state);
  });

  const janEl = root.querySelector("#janFilter");
  janEl.value = state.janApplied || "";
  janEl.addEventListener("change", (e) => {
    state.janApplied = e.target.value;
    applyFilterAndRender(root, state);
  });

  const statusEl = root.querySelector("#statusFilter");
  statusEl.value = state.statusApplied || "";
  statusEl.addEventListener("change", (e) => {
    state.statusApplied = e.target.value;
    applyFilterAndRender(root, state);
  });

  const categoryEl = root.querySelector("#categoryFilter");
  categoryEl.value = state.categoryApplied || "";
  categoryEl.addEventListener("change", (e) => {
    state.categoryApplied = e.target.value;
    applyFilterAndRender(root, state);
  });

  brandEl.addEventListener("change", (e) => { state.brandDraft = e.target.value; });
  qEl.addEventListener("input", (e) => { state.qDraft = e.target.value; });

  // Enter => submit => 検索
  root.querySelector("#searchForm").addEventListener("submit", (e) => {
    e.preventDefault();
    state.brandApplied = state.brandDraft || "";
    state.qApplied = state.qDraft || "";
    applyFilterAndRender(root, state);
  });

  root.querySelector("#btnClear").addEventListener("click", () => {
    state.brandDraft = "";
    state.qDraft = "";
    state.brandApplied = "";
    state.qApplied = "";
    state.categoryApplied = "";
    categoryEl.value = "";
    state.asinApplied = "";
    asinEl.value = "";
    state.janApplied = "";
    janEl.value = "";
    state.statusApplied = "";
    statusEl.value = "";
    brandEl.value = "";
    qEl.value = "";
    applyFilterAndRender(root, state);
  });

  root.querySelector("#btnNew").addEventListener("click", () => {
    location.hash = "#/new";
  });

  applyFilterAndRender(root, state, { keepVisible: true });
}

function applyFilterAndRender(root, state, opts = {}) {
  if (!opts.keepVisible || !state._visibleCount) {
    state._visibleCount = LIST_PAGE_SIZE;
  }
  if (state._listObserver) {
    state._listObserver.disconnect();
    state._listObserver = null;
  }
  const q = (state.qApplied || "").toLowerCase();
  const brand = state.brandApplied || "";
  const cards = state.cards || [];

  const byTitle = (a, b) => {
    const c = String(a?.data?.title || "").localeCompare(String(b?.data?.title || ""), "ja");
    if (c !== 0) return c;
    return String(a?.file || "").localeCompare(String(b?.file || ""), "ja");
  };
  const dateKey = (x, key) => {
    const v = x?.data?.[key];
    return (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) ? v : "";
  };
  let sorted;
  if (state.sortMode === "checkedAsc") {
    sorted = [...cards].sort((a, b) => {
      const ka = dateKey(a, "checkedAt"), kb = dateKey(b, "checkedAt");
      if (!ka && kb) return -1;
      if (ka && !kb) return 1;
      if (ka !== kb) return ka < kb ? -1 : 1;
      return byTitle(a, b);
    });
  } else if (state.sortMode === "usageDesc" || state.sortMode === "usageAsc") {
    const dir = state.sortMode === "usageDesc" ? -1 : 1;
    sorted = [...cards].sort((a, b) => {
      const na = usageCount(state, a.file), nb = usageCount(state, b.file);
      // 索引が無い場合はタイトル順にフォールバック
      if (na === null || nb === null) return byTitle(a, b);
      if (na !== nb) return (na - nb) * dir;
      return byTitle(a, b);
    });
  } else if (state.sortMode === "updatedDesc") {
    sorted = [...cards].sort((a, b) => {
      const ka = dateKey(a, "updatedAt"), kb = dateKey(b, "updatedAt");
      if (ka !== kb) return ka > kb ? -1 : 1;
      return byTitle(a, b);
    });
  } else {
    sorted = [...cards].sort(byTitle);
  }

  const category = state.categoryApplied || "";
  const filtered = sorted.filter((x) => {
    if (!x) return false;
    if (brand && (x.brandKey || "(none)") !== brand) return false;
    if (category === "__none__" && x.data?.category) return false;
    if (category && category !== "__none__" && x.data?.category !== category) return false;
    const asinFilter = state.asinApplied || "";
    const hasAsin = Array.isArray(x.data?.asins) && x.data.asins.length > 0;
    if (asinFilter === "has" && !hasAsin) return false;
    if (asinFilter === "none" && hasAsin) return false;
    const janFilter = state.janApplied || "";
    const hasJan = Array.isArray(x.data?.jans) && x.data.jans.length > 0;
    if (janFilter === "has" && !hasJan) return false;
    if (janFilter === "none" && hasJan) return false;
    const statusFilter = state.statusApplied || "";
    const draft = x.data?.status === "ai-draft";
    if (statusFilter === "ai-draft" && !draft) return false;
    if (statusFilter === "normal" && draft) return false;
    if (!q) return true;
    const t =
      (x.data?.title || "") + " " +
      (x.file || "") + " " +
      (x.data?.desc || "") + " " +
      (x.data?.aUrl || "") + " " +
      (x.data?.yUrl || "") + " " +
      (x.data?.rUrl || "") + " " +
      (x.data?.category || "") + " " +
      (Array.isArray(x.data?.tags) ? x.data.tags.join(" ") : "") + " " +
      (Array.isArray(x.data?.asins) ? x.data.asins.join(" ") : "") + " " +
      (Array.isArray(x.data?.jans) ? x.data.jans.join(" ") : "");
    return t.toLowerCase().includes(q);
  });

  const countEl = root.querySelector("#count");
  if (countEl) {
    countEl.textContent =
      `件数：${filtered.length} / ${cards.length}（適用中：ブランド=${brand || "すべて"} / category=${category === "__none__" ? "未分類" : (category || "すべて")} / ASIN=${state.asinApplied === "has" ? "あり" : state.asinApplied === "none" ? "なし" : "すべて"} / 検索=${state.qApplied ? "あり" : "なし"}）`;
  }

  state._filtered = filtered;

  const listEl = root.querySelector("#list");
  const visible = Math.min(state._visibleCount, filtered.length);
  listEl.innerHTML =
    filtered.slice(0, visible).map((x) => cardHtml(state, x)).join("") +
    moreHtml(filtered.length - visible);

  wireListButtons(root, state, listEl);
  observeListMore(root, state, listEl);
}

/** 追加表示ボタン（残りがあるときだけ） */
function moreHtml(remaining) {
  if (remaining <= 0) return "";
  return `<div id="listMore" class="list-more">
    <button type="button" data-act="more">もっと表示（残り ${remaining} 件）</button>
    <button type="button" data-act="all">すべて表示</button>
  </div>`;
}

/** 次のチャンク（または全件）を末尾へ追加描画する */
function loadMoreCards(root, state, all = false) {
  const filtered = state._filtered || [];
  const from = Math.min(state._visibleCount || LIST_PAGE_SIZE, filtered.length);
  const to = all ? filtered.length : Math.min(from + LIST_PAGE_SIZE, filtered.length);
  if (to <= from) return;
  state._visibleCount = to;

  const moreEl = root.querySelector("#listMore");
  const html = filtered.slice(from, to).map((x) => cardHtml(state, x)).join("");
  if (moreEl) {
    moreEl.insertAdjacentHTML("beforebegin", html);
    const remaining = filtered.length - to;
    if (remaining > 0) {
      moreEl.outerHTML = moreHtml(remaining);
      observeListMore(root, state, root.querySelector("#list"));
    } else {
      moreEl.remove();
      if (state._listObserver) {
        state._listObserver.disconnect();
        state._listObserver = null;
      }
    }
  }
}

/** 末尾ボタンが見えたら自動で次チャンクを追加する */
function observeListMore(root, state, listEl) {
  const moreEl = root.querySelector("#listMore");
  if (!moreEl || typeof IntersectionObserver === "undefined") return;
  if (state._listObserver) state._listObserver.disconnect();
  state._listObserver = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) loadMoreCards(root, state);
  }, { rootMargin: "600px" });
  state._listObserver.observe(moreEl);
}

/** ボタンはイベント委譲で1つだけ配線する（従来はカード4個×全件） */
function wireListButtons(root, state, listEl) {
  if (listEl.dataset.wired) return;
  listEl.dataset.wired = "1";
  listEl.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-act]");
    if (!btn || !listEl.contains(btn)) return;
    {
      const act = btn.dataset.act;
      if (act === "more") { loadMoreCards(root, state); return; }
      if (act === "all") { loadMoreCards(root, state, true); return; }
      const file = btn.dataset.file;
      const item = (state.cards || []).find((c) => c && c.file === file);
      if (!item) return;

      if (act === "edit") {
        location.hash = `#/edit?file=${encodeURIComponent(file)}`;
        return;
      }

      if (act === "usage") {
        showUsageModal(state, file, item.data?.title || "");
        return;
      }

      if (act === "mark-checked") {
        await markCheckedToday(root, state, item, btn);
        return;
      }

      let text = "";
      if (act === "copy-embed") text = buildEmbedTag(state.manifest.baseUrl, file);

      const ok = await copyText(text);
      const old = btn.textContent;
      btn.textContent = ok ? "OK" : "NG";
      setTimeout(() => (btn.textContent = old), 700);
    }
  });
}

/** 索引の鮮度表示（高速化索引・利用先索引） */
function indexInfoText(state) {
  const parts = [];
  parts.push(state.productsIndexGeneratedAt
    ? `商品索引: ${state.productsIndexGeneratedAt}`
    : "商品索引: なし（個別取得）");
  parts.push(state.usageIndex?.generatedAt
    ? `利用先索引: ${state.usageIndex.generatedAt}`
    : "利用先索引: なし");
  return parts.join(" / ");
}

function cardHtml(state, x) {
  const title = x.data?.title || "(タイトル未設定)";
  const imgUrl = (x.data?.imgUrl || "").trim();

  const thumb = imgUrl
    ? `<div class="thumb"><img src="${esc(imgUrl)}" alt="" loading="lazy" decoding="async"></div>`
    : `<div class="thumb"><div class="noimg">no image</div></div>`;

  const err = x.data?._error
    ? `<div class="small">取得失敗: ${esc(x.data._error)}</div>`
    : "";

  return `
    <div class="card">
      <div class="card-head">
        <div>
          <div class="card-title">${esc(title)}</div>
          <div class="card-file">${esc(x.file)}</div>
          <div class="badge-row">${usageBadge(state, x.file)} ${checkedBadge(x)} ${categoryBadges(x)} ${draftBadge(x)} ${attributeBadges(x)} ${defectBadges(x)}</div>
        </div>
        <div class="card-actions">
          <button type="button" data-act="copy-embed" data-file="${esc(x.file)}">埋め込みタグ</button>
          <button type="button" data-act="edit" data-file="${esc(x.file)}">編集</button>
          <button type="button" data-act="usage" data-file="${esc(x.file)}">利用先記事確認</button>
          ${x.data?.checkedAt === todayString()
            ? `<button type="button" disabled>今日確認済み</button>`
            : `<button type="button" data-act="mark-checked" data-file="${esc(x.file)}">今日確認済みにする</button>`}
        </div>
      </div>

      <div class="card-body">
        ${thumb}
        <div>
          ${kvLineNoCopy("desc", x.data?.desc)}
          ${err}
        </div>
      </div>
    </div>
  `;
}

function checkedBadge(x) {
  const v = x.data?.checkedAt;
  if (!(typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v))) {
    return `<span class="badge badge-none">未確認（記録なし）</span>`;
  }
  const days = Math.floor((Date.now() - Date.parse(v + "T00:00:00")) / 86400000);
  const cls = days >= 365 ? "badge-old" : days >= 180 ? "badge-mid" : "badge-ok";
  return `<span class="badge ${cls}">確認 ${esc(v)}（${days}日前）</span>`;
}

/** category / tags バッジ（未分類は弱め警告） */
function categoryBadges(x) {
  if (!x.data || x.data._error) return "";
  const parts = [];
  if (x.data.category) parts.push(`<span class="badge badge-cat">${esc(x.data.category)}</span>`);
  else parts.push(`<span class="badge badge-defect-weak">未分類</span>`);
  if (Array.isArray(x.data.tags)) {
    for (const t of x.data.tags) parts.push(`<span class="badge badge-tag">${esc(t)}</span>`);
  }
  return parts.join(" ");
}

/** AI下書きバッジ（needsReview件数付き） */
function draftBadge(x) {
  if (x.data?.status !== "ai-draft") return "";
  const n = Array.isArray(x.data.needsReview) ? x.data.needsReview.length : 0;
  return `<span class="badge badge-draft">AI下書き${n ? `（要確認${n}件）` : ""}</span>`;
}


/** レコード属性バッジ: JAN/ASIN/URL有無/画像/表示形式/更新日などを一目で把握できるように */
function attributeBadges(x) {
  if (!x.data || x.data._error) return "";
  const d = x.data;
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
function defectBadges(x) {
  if (!x.data || x.data._error) return "";
  const empty = (v) => v === undefined || v === null || String(v).trim() === "";
  const strong = [];
  const weak = [];
  if (empty(x.data.title)) strong.push("title空");
  if (empty(x.data.imgUrl)) {
    // AI下書きは画像未設定が前提なので弱め表示
    if (x.data.status === "ai-draft") weak.push("imgUrl空");
    else strong.push("imgUrl空");
  }
  if (empty(x.data.aUrl)) strong.push("aUrl空");
  if (empty(x.data.desc)) weak.push("desc空");
  if (empty(x.data.yUrl)) weak.push("yUrl空");
  if (empty(x.data.rUrl)) weak.push("rUrl空");
  // アフィリエイト化URLの可視化（設計ポリシー違反）
  for (const a of detectAffiliateUrls(x.data)) {
    if (a.field === "rUrl") strong.push("楽天短縮URL");
    else strong.push(`${a.field}アフィリ`);
  }
  return [
    ...strong.map((t) => `<span class="badge badge-defect-strong">${esc(t)}</span>`),
    ...weak.map((t) => `<span class="badge badge-defect-weak">${esc(t)}</span>`)
  ].join(" ");
}

/** 一覧から checkedAt / updatedAt を当日にして保存する */
async function markCheckedToday(root, state, item, btn) {
  const title = item.data?.title || "(タイトル未設定)";

  // 保存先フォルダ未設定・未対応ブラウザでは編集画面へ誘導する
  const dir = fsSupported() ? await getProductsDirHandle().catch(() => null) : null;
  if (!dir) {
    const goEdit = confirm(
      "保存先フォルダが未設定のため、一覧から直接保存できません。\n" +
      "画面上部の「保存先フォルダを設定」で products フォルダを選択するか、編集画面で保存してください。\n\n" +
      "この商品の編集画面を開きますか？"
    );
    if (goEdit) location.hash = `#/edit?file=${encodeURIComponent(item.file)}`;
    return;
  }

  // 誤クリック防止の確認
  if (!confirm(`「${title}」\n(${item.file})\nを今日確認済みにして保存しますか？`)) return;

  const old = btn.textContent;
  btn.disabled = true;
  btn.textContent = "保存中…";
  try {
    const data = structuredClone(item.data || {});
    delete data._error;
    data.checkedAt = todayString();
    data.updatedAt = todayString();
    await saveJsonToProducts(item.file, data);
    item.data = data;
    btn.textContent = "保存しました";
    // フィードバックを見せてから再描画（古い順ソートではカードが後ろへ移動する）
    setTimeout(() => applyFilterAndRender(root, state, { keepVisible: true }), 800);
  } catch (e) {
    btn.disabled = false;
    btn.textContent = old;
    alert("保存に失敗しました: " + (e?.message || e));
  }
}
