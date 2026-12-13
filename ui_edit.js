// ui_edit.js (DIV preview version)
import { validateKattene, validateFilename, DEFAULT_FILENAME, todayString, CATEGORIES } from "./validate.js";
import { normalizeAmazonUrl, normalizeUrlLite, stripAffiliateParams, detectAffiliateUrls } from "./normalize.js";
import { buildEmbedTag } from "./template.js";
import { copyText } from "./clipboard.js";
import { isSupported as fsSupported, saveJsonToProducts } from "./fs_access.js";
import { showUsageModal, usageCount } from "./usage.js";

// ★ 追加（common.jsから）

export function renderEdit(root, state, file) {
  const item = state.cards.find(x => x.file === file);
  if (!item) {
    root.innerHTML = `<div>対象が見つかりません</div>`;
    return;
  }
  const data = structuredClone(item.data || {});
  root.innerHTML = buildFormHtml(file, data, [], false, state);
  wire(root, state, file, data, false);
}

export function renderNew(root, state) {
  const data = {
    title: "",
    imgUrl: "",
    imgWidth: 200,
    aUrl: "",
    yUrl: "",
    rUrl: "",
    btnStyle: "__three",
    desc: "",
    updatedAt: todayString(),
    checkedAt: todayString()
  };
  const defaultFile = DEFAULT_FILENAME;

  root.innerHTML = buildFormHtml(
    defaultFile,
    data,
    [
      "※ ファイル名を入力して保存/ダウンロードしてください",
      "※ ローカル保存を使う場合は、画面上部で保存先フォルダを設定してください"
    ],
    true,
    state
  );

  wire(root, state, defaultFile, data, true);
}

function wire(root, state, file, data, isNew) {
  const form = root.querySelector("form");

  const refresh = () => {
    readForm(form, data);
    updateErrors(root, data);
    updatePreviewWithCommon(root, data);
  };

  form.addEventListener("input", refresh);

  root.querySelector("#btnNormalize").addEventListener("click", () => {
    readForm(form, data);
    data.aUrl = normalizeAmazonUrl(stripAffiliateParams(data.aUrl));
    data.yUrl = normalizeUrlLite(stripAffiliateParams(data.yUrl));
    data.rUrl = normalizeUrlLite(stripAffiliateParams(data.rUrl));
    writeForm(form, data);
    updateErrors(root, data);
    updatePreviewWithCommon(root, data);
  });

  root.querySelector("#btnCopyTag").addEventListener("click", async () => {
    const fname = currentFilename(root, file);
    const tag = buildEmbedTag(state.manifest.baseUrl, fname);
    const ok = await copyText(tag);
    flash(root.querySelector("#btnCopyTag"), ok ? "コピー済" : "失敗");
  });

  root.querySelector("#btnDownload").addEventListener("click", () => {
    readForm(form, data);
    if (!preSaveCheck(root, state, file, data, isNew)) return;
    writeForm(form, data);
    data.updatedAt = todayString();
    const errs = validateKattene(data);
    if (errs.length) {
      alert("エラーがあります：\n- " + errs.join("\n- "));
      return;
    }
    writeForm(form, data);
    const fname = currentFilename(root, file);
    downloadJson(fname, data);
  });

  const btnSaveLocal = root.querySelector("#btnSaveLocal");
  if (btnSaveLocal) {
    btnSaveLocal.addEventListener("click", async () => {
      if (!fsSupported()) {
        alert("このブラウザはローカル保存に未対応です（Chrome/Edge推奨）");
        return;
      }

      readForm(form, data);
      if (!preSaveCheck(root, state, file, data, isNew)) return;
      writeForm(form, data);
      data.updatedAt = todayString();
      const errs = validateKattene(data);
      if (errs.length) {
        alert("エラーがあります：\n- " + errs.join("\n- "));
        return;
      }

      const fname = currentFilename(root, file);

      try {
        btnSaveLocal.disabled = true;
        btnSaveLocal.textContent = "保存中…";

        writeForm(form, data);
        const saved = await saveJsonToProducts(fname, data);

        btnSaveLocal.textContent = "保存しました";
        setTimeout(() => {
          btnSaveLocal.textContent = "PCへ保存（products）";
        }, 900);

        alert(`保存しました：${saved}\n\n次に update_manifest.ps1 を実行してください。`);
      } catch (e) {
        alert("保存に失敗: " + (e?.message || e));
        btnSaveLocal.textContent = "PCへ保存（products）";
      } finally {
        btnSaveLocal.disabled = false;
      }
    });
  }

  const btnChecked = root.querySelector("#btnChecked");
  if (btnChecked) {
    btnChecked.addEventListener("click", () => {
      readForm(form, data);
      data.checkedAt = todayString();
      writeForm(form, data);
      updateErrors(root, data);
      flash(btnChecked, "確認済みにしました（保存で確定）");
    });
  }

  root.querySelector("#btnUsage").addEventListener("click", () => {
    if (isNew) { alert("新規作成中のパーツはまだ利用先がありません。"); return; }
    showUsageModal(state, file, data.title || "");
  });

  root.querySelector("#btnBack").addEventListener("click", () => {
    location.hash = "#/";
  });

  // 初期描画
  writeForm(form, data);
  updateErrors(root, data);
  updatePreviewWithCommon(root, data);
}


/**
 * 保存・ダウンロード前の誤入力チェック。続行してよければ true。
 * - 新規時: ファイル名（デフォルトのまま/形式）はブロック、既存名との重複は強めの確認
 * - アフィリエイト化URL: 変換可能なものは自動変換を提案、変換不可は警告のうえ確認
 */
function preSaveCheck(root, state, file, data, isNew) {
  if (isNew) {
    const rawName = (root.querySelector("#filename")?.value || "").trim();
    const nameErrs = validateFilename(rawName);
    if (nameErrs.length) {
      alert("ファイル名を確認してください：\n- " + nameErrs.join("\n- "));
      root.querySelector("#filename")?.focus();
      return false;
    }
    const fname = currentFilename(root, file);
    const existing = (state.cards || []).find((c) => c && c.file === fname);
    const inManifest = (state.manifest?.files || []).includes(fname);
    if (existing || inManifest) {
      const title = existing?.data?.title || "(タイトル不明)";
      const ok = confirm(
        `ファイル名「${fname}」は既に存在します。\n` +
        `既存の商品: ${title}\n\n` +
        "このまま保存すると既存JSONを上書きします。本当に上書きしますか？"
      );
      if (!ok) return false;
    }
  }

  if (!data.category) {
    const ok = confirm("category が未分類です。このまま保存しますか？");
    if (!ok) return false;
  }
  if (Array.isArray(data.tags) && data.tags.length) {
    const known = new Set((state.cards || []).flatMap((c) => Array.isArray(c?.data?.tags) ? c.data.tags : []));
    const newTags = data.tags.filter((t) => !known.has(t));
    if (newTags.length) {
      const ok = confirm(
        "既存にない新しいタグが含まれています（表記ゆれ防止の確認です）。\n\n" +
        newTags.map((t) => `- ${t}`).join("\n") +
        "\n\nこのタグで保存しますか？"
      );
      if (!ok) return false;
    }
  }

  const affiliate = detectAffiliateUrls(data);
  if (affiliate.length) {
    const lines = affiliate.map((a) =>
      `- ${a.field}: ${a.reason}` + (a.fixed ? "\n  → ソースURLへ変換できます" : "\n  → 自動変換できません（手動でソースURLに直してください）")
    );
    const ok = confirm(
      "アフィリエイト化されたURLが含まれています。\n" +
      "JSONにはソースURLのみを入れ、アフィリエイト化は表示時に行う設計です。\n\n" +
      lines.join("\n") +
      "\n\nOK: 変換できるものはソースURLへ変換して保存を続けます（変換できないものはそのまま）\n" +
      "キャンセル: 保存を中止します"
    );
    if (!ok) return false;
    for (const a of affiliate) {
      if (a.fixed) data[a.field] = a.fixed;
    }
  }
  return true;
}

function updatePreviewWithCommon(root, data) {
  const el = root.querySelector("#previewArea");
  if (!el) return;

  console.log(data);
  const amazonUrl = generateAmazonAffiliateLink(data.aUrl, "yusatosh-22");
  const rakutenUrl = data.rUrl
    ? generateRakutenAffiliateUrl(data.rUrl)
    : "";

  el.innerHTML = insKattene(
    data.title,
    data.imgUrl,
    data.imgWidth,
    amazonUrl,
    data.yUrl || "",
    rakutenUrl,
    data.btnStyle || "__three",
    data.desc || ""
  );
}

function currentFilename(root, fallbackFile) {
  let fname = fallbackFile;
  const fnEl = root.querySelector("#filename");
  if (fnEl) fname = (fnEl.value || "").trim() || fallbackFile;
  if (!fname.endsWith(".json")) fname += ".json";
  return fname;
}

function buildFormHtml(file, data, notes = [], isNew = false, state = null) {
  const knownTags = Array.from(new Set(
    (state?.cards || []).flatMap((c) => Array.isArray(c?.data?.tags) ? c.data.tags : [])
  )).sort((a, b) => a.localeCompare(b, "ja"));
  const noteHtml = notes.length
    ? `<div class="small">${notes.map(escapeHtml).join("<br>")}</div>`
    : "";

  const headerLeft = isNew
    ? `
      <div class="left">
        <label class="small">ファイル名（.json）</label>
        <input id="filename" value="${escapeAttr(file)}" />
      </div>
    `
    : `
      <div class="left">
        <h2>${escapeHtml(file)}</h2>
      </div>
    `;

  return `
    <div class="edit-top">
      ${headerLeft}
      <div>
        <button type="button" id="btnBack">一覧へ戻る</button>
      </div>
    </div>

    ${noteHtml}
    <div id="errors" class="small"></div>

    <form class="form-grid">
      <div class="row-compact">
        <div>
          <label class="small">title</label><br>
          <input name="title" value="${escapeAttr(data.title || "")}" />
        </div>

        <div>
          <label class="small">btnStyle</label><br>
          <select name="btnStyle">
            ${["__one","__two","__three","__four","__five"].map(v =>
              `<option value="${v}" ${data.btnStyle===v ? "selected":""}>${v}</option>`
            ).join("")}
          </select>
        </div>

        <div>
          <label class="small">imgWidth</label><br>
          <input name="imgWidth" value="${escapeAttr(data.imgWidth ?? 200)}" />
        </div>
      </div>

      <div class="row-1col">
        <label class="small">imgUrl</label><br>
        <input name="imgUrl" value="${escapeAttr(data.imgUrl || "")}" />
      </div>

      <div class="row-1col">
        <label class="small">aUrl（Amazon）</label><br>
        <input name="aUrl" value="${escapeAttr(data.aUrl || "")}" />
      </div>

      <div class="row-1col">
        <label class="small">yUrl（Yahoo）</label><br>
        <input name="yUrl" value="${escapeAttr(data.yUrl || "")}" />
      </div>

      <div class="row-1col">
        <label class="small">rUrl（楽天）</label><br>
        <input name="rUrl" value="${escapeAttr(data.rUrl || "")}" />
      </div>

      <div class="row-dates">
        <div>
          <label class="small">updatedAt（保存時に自動更新）</label><br>
          <input name="updatedAt" value="${escapeAttr(data.updatedAt || "")}" placeholder="YYYY-MM-DD" />
        </div>
        <div>
          <label class="small">checkedAt（最終確認日）</label><br>
          <input name="checkedAt" value="${escapeAttr(data.checkedAt || "")}" placeholder="YYYY-MM-DD" />
        </div>
        <div>
          <button type="button" id="btnChecked">今日確認済みにする</button>
        </div>
      </div>

      <div class="row-dates">
        <div>
          <label class="small">category（ジャンル）</label><br>
          <select name="category">
            <option value="" ${!data.category ? "selected" : ""}>（未分類）</option>
            ${CATEGORIES.map(v =>
              `<option value="${v}" ${data.category===v ? "selected":""}>${v}</option>`
            ).join("")}
          </select>
        </div>
        <div>
          <label class="small">tags（日本語、読点・カンマ区切り）</label><br>
          <input name="tags" list="knownTags" value="${escapeAttr(Array.isArray(data.tags) ? data.tags.join("、") : "")}" placeholder="例: シーバス、ライトゲーム" />
          <datalist id="knownTags">
            ${knownTags.map(t => `<option value="${escapeAttr(t)}"></option>`).join("")}
          </datalist>
        </div>
      </div>

      <div class="row-1col">
        <label class="small">desc</label><br>
        <textarea name="desc">${escapeHtml(data.desc || "")}</textarea>
      </div>
    </form>

    <div class="primary-actions">
      <button type="button" id="btnNormalize">URL正規化</button>
      <button type="button" id="btnCopyTag">埋め込みタグをコピー</button>
      <button type="button" id="btnUsage">利用先記事確認</button>
      <button type="button" id="btnDownload">JSONをダウンロード</button>
      <button type="button" id="btnSaveLocal">PCへ保存（products）</button>
    </div>

    <div class="preview-wrap">
      <div class="preview-title">プレビュー</div>
      <div id="previewArea"></div>
    </div>
  `;
}

function readForm(form, data) {
  const fd = new FormData(form);
  for (const [k, v] of fd.entries()) {
    if (k === "imgWidth") data[k] = v === "" ? 200 : Number(v);
    else if ((k === "updatedAt" || k === "checkedAt" || k === "category") && String(v).trim() === "") delete data[k];
    else if (k === "tags") {
      const tags = Array.from(new Set(String(v).split(/[、,]/).map((t) => t.trim()).filter(Boolean)));
      if (tags.length) data.tags = tags; else delete data.tags;
    }
    else data[k] = String(v);
  }
}

function writeForm(form, data) {
  form.title.value = data.title || "";
  form.btnStyle.value = data.btnStyle || "__three";
  form.imgUrl.value = data.imgUrl || "";
  form.imgWidth.value = data.imgWidth ?? 200;
  form.aUrl.value = data.aUrl || "";
  form.yUrl.value = data.yUrl || "";
  form.rUrl.value = data.rUrl || "";
  form.desc.value = data.desc || "";
  if (form.updatedAt) form.updatedAt.value = data.updatedAt || "";
  if (form.checkedAt) form.checkedAt.value = data.checkedAt || "";
  if (form.category) form.category.value = data.category || "";
  if (form.tags) form.tags.value = Array.isArray(data.tags) ? data.tags.join("、") : "";
}

function updateErrors(root, data) {
  const errs = validateKattene(data);
  const el = root.querySelector("#errors");
  el.innerHTML = errs.length
    ? "エラー：<br>" + errs.map(e => `- ${escapeHtml(e)}`).join("<br>")
    : "OK";
}

function downloadJson(file, data) {
  const blob = new Blob(
    [JSON.stringify(data, null, 2) + "\n"],
    { type: "application/json;charset=utf-8" }
  );
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = file;
  a.click();
  URL.revokeObjectURL(a.href);
}

function flash(btn, text) {
  const old = btn.textContent;
  btn.textContent = text;
  setTimeout(() => (btn.textContent = old), 900);
}

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
  }[m]));
}

function escapeAttr(s) {
  return escapeHtml(s).replace(/`/g, "&#96;");
}
