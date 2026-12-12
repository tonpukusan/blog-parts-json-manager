// usage.js
// 利用箇所（逆引き索引 usage-index.json）の読み込みと「利用先記事確認」モーダル。
// 索引は Apps Script buildUsageIndex() が生成し、blog-parts 直下に置く想定。
// 索引が無い場合は null を返し、呼び出し側は従来表示のまま動く。

/** manifest.baseUrl（.../blog-parts/products/）から usage-index.json のURLを導出 */
export function usageIndexUrl(manifest) {
  const base = manifest?.baseUrl || "";
  if (base.endsWith("/products/")) return base.slice(0, -"products/".length) + "usage-index.json";
  return "usage-index.json";
}

/** usage-index.json を取得する。無ければ null（壊れない） */
export async function loadUsageIndex(manifest) {
  try {
    const r = await fetch(usageIndexUrl(manifest), { cache: "no-store" });
    if (!r.ok) return null;
    const idx = await r.json();
    if (!idx || typeof idx !== "object" || typeof idx.usage !== "object") return null;
    return idx;
  } catch {
    return null;
  }
}

/** そのファイルの利用明細（無ければ空配列）。索引自体が無ければ null */
export function usageEntries(state, file) {
  if (!state.usageIndex) return null;
  return state.usageIndex.usage[file] || [];
}

export function usageCount(state, file) {
  const e = usageEntries(state, file);
  return e === null ? null : e.length;
}

/** 一覧カード用バッジ。索引が無ければ空文字 */
export function usageBadge(state, file) {
  const n = usageCount(state, file);
  if (n === null) return "";
  if (n === 0) return `<span class="badge badge-usage-none">未使用</span>`;
  return `<span class="badge badge-usage">利用 ${n}件</span>`;
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;",
  }[m]));
}

/** Blogger記事編集画面URL */
export function bloggerEditUrl(blogId, postId) {
  return `https://www.blogger.com/blog/post/edit/${encodeURIComponent(blogId)}/${encodeURIComponent(postId)}`;
}

/** 「利用先記事確認」モーダルを表示する */
export function showUsageModal(state, file, title) {
  closeUsageModal();
  const idx = state.usageIndex;
  const entries = usageEntries(state, file);

  let bodyHtml;
  if (entries === null) {
    bodyHtml = `
      <p>利用先索引（usage-index.json）がまだ生成・配置されていません。</p>
      <p class="small">Apps Script の <code>buildUsageIndex()</code> を実行して生成し、
      blog-parts リポジトリ直下に <code>usage-index.json</code> を置くと、
      ここに利用先記事が表示されます。</p>`;
  } else if (entries.length === 0) {
    bodyHtml = `<p>このパーツは、対象ブログのどの記事からも利用されていません（未使用）。</p>`;
  } else {
    const rows = entries.map((e) => `
      <tr>
        <td>${esc(e.blog || "")}</td>
        <td>${e.url
          ? `<a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(e.title || "(タイトルなし)")}</a>`
          : esc(e.title || "(タイトルなし)")}</td>
        <td>${(e.blogId && e.postId)
          ? `<a href="${esc(bloggerEditUrl(e.blogId, e.postId))}" target="_blank" rel="noopener">編集</a>`
          : ""}</td>
      </tr>`).join("");
    bodyHtml = `
      <table class="usage-table">
        <thead><tr><th>ブログ</th><th>記事タイトル</th><th>Blogger</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>`;
  }

  const generated = idx?.generatedAt
    ? `<div class="small">索引生成日時: ${esc(idx.generatedAt)}</div>` : "";
  const total = entries === null ? "" : `（合計 ${entries.length}件）`;

  const overlay = document.createElement("div");
  overlay.id = "usageModalOverlay";
  overlay.className = "modal-overlay";
  overlay.innerHTML = `
    <div class="modal-box" role="dialog" aria-modal="true">
      <div class="modal-head">
        <div>
          <div class="card-title">利用先記事確認 ${esc(total)}</div>
          <div class="card-file">${esc(title || "")} / ${esc(file)}</div>
          ${generated}
        </div>
        <button type="button" id="usageModalClose">閉じる</button>
      </div>
      <div class="modal-body">${bodyHtml}</div>
    </div>`;
  document.body.appendChild(overlay);

  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) closeUsageModal();
  });
  overlay.querySelector("#usageModalClose").addEventListener("click", closeUsageModal);
  document.addEventListener("keydown", usageModalKeydown);
}

function usageModalKeydown(e) {
  if (e.key === "Escape") closeUsageModal();
}

export function closeUsageModal() {
  document.getElementById("usageModalOverlay")?.remove();
  document.removeEventListener("keydown", usageModalKeydown);
}
