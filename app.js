import { loadManifest, loadCardsProgressive, loadProductsIndex, cardsFromIndex } from "./data_loader.js";
import { loadUsageIndex } from "./usage.js";
import { renderList } from "./ui_list.js";
import { renderEdit, renderNew } from "./ui_edit.js";

import {
  isSupported as fsSupported,
  getProductsDirHandle,
  pickProductsDir,
  clearProductsDirSetting
} from "./fs_access.js";

const state = {
  manifest: null,
  cards: [],
  loading: false,
  loaded: 0,
  total: 0,
  productsIndexGeneratedAt: null, // 高速化索引の生成日時（無ければnull）
  usageIndex: null // 利用先逆引き索引（無ければnull）
};

const appEl = document.getElementById("app");
const fsBarEl = document.getElementById("fsbar");

function route() {
  const hash = location.hash || "#/";
  const [path, qs] = hash.slice(1).split("?");
  const params = new URLSearchParams(qs || "");

  if (path === "/" || path === "") {
    renderList(appEl, state);
    return;
  }
  if (path === "/edit") {
    const file = params.get("file");
    renderEdit(appEl, state, file);
    return;
  }
  if (path === "/new") {
    renderNew(appEl, state);
    return;
  }

  appEl.innerHTML = `<p>Not found</p>`;
}

function isListRoute() {
  const hash = location.hash || "#/";
  const [path] = hash.slice(1).split("?");
  return path === "/" || path === "";
}

async function renderFsBar() {
  if (!fsBarEl) return;

  if (!fsSupported()) {
    fsBarEl.innerHTML = `
      <div style="color:#666;">
        ローカル保存：このブラウザは未対応です（Chrome/Edge推奨）
      </div>
    `;
    return;
  }

  const handle = await getProductsDirHandle();
  const status = handle ? "設定済み" : "未設定";

  fsBarEl.innerHTML = `
    <div style="display:flex; gap:10px; align-items:center; flex-wrap:wrap;">
      <div>ローカル保存（products）：<b>${status}</b></div>
      <button id="btnPickDir" style="padding:6px 10px;">保存先フォルダを設定</button>
      <button id="btnClearDir" style="padding:6px 10px;">設定解除</button>
      <div style="color:#666;">※初回だけ C:\\Repo\\blog-parts\\products を選択</div>
    </div>
  `;

  fsBarEl.querySelector("#btnPickDir").addEventListener("click", async () => {
    try {
      await pickProductsDir();
      await renderFsBar();
      alert("保存先フォルダを設定しました。以後は新規/編集画面の「PCへ保存」が使えます。");
    } catch (e) {
      alert("フォルダ設定に失敗: " + (e?.message || e));
    }
  });

  fsBarEl.querySelector("#btnClearDir").addEventListener("click", async () => {
    await clearProductsDirSetting();
    await renderFsBar();
  });
}

async function boot() {
  state.loading = true;

  window.addEventListener("hashchange", route);

  // 先にUIを出す
  route();
  await renderFsBar();

  // manifest と高速化索引を並行取得
  const [manifest, productsIndex] = await Promise.all([
    loadManifest("manifest.json"),
    loadProductsIndex("products-index.json")
  ]);
  state.manifest = manifest;
  state.total = (state.manifest.files || []).length;

  // 利用先索引は表示をブロックしない（取れたら再描画）
  loadUsageIndex(state.manifest).then((idx) => {
    state.usageIndex = idx;
    if (isListRoute()) route();
  });

  const onBatch = (batch) => {
    state.cards.push(...batch);
    state.loaded = state.cards.length;
    state._brandCacheReady = false;
    if (isListRoute()) route();
  };

  if (productsIndex) {
    // 高速パス: 索引1回fetchで全件表示。未収録分だけ個別fetchで補う
    state.productsIndexGeneratedAt = productsIndex.generatedAt || null;
    const { cards, missing } = cardsFromIndex(state.manifest, productsIndex);
    onBatch(cards);
    if (missing.length > 0) {
      await loadCardsProgressive(state.manifest, onBatch,
        { concurrency: 6, batchSize: 20, files: missing });
    }
  } else {
    // フォールバック: 従来の個別fetch（progressive）
    await loadCardsProgressive(state.manifest, onBatch,
      { concurrency: 6, batchSize: 20 });
  }

  state.loading = false;
  if (isListRoute()) route();
}

boot().catch(err => {
  console.error(err);
  appEl.innerHTML = `<p style="color:#b00020">初期化に失敗しました。Consoleを確認してください。</p>`;
});
