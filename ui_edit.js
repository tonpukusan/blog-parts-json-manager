// ui_edit.js (DIV preview version)
import { validateKattene, validateFilename, DEFAULT_FILENAME, todayString, CATEGORIES, stripEmptyArrayKeys } from "./validate.js";
import { normalizeAmazonUrl, normalizeUrlLite, stripAffiliateParams, detectAffiliateUrls } from "./normalize.js";
import { buildEmbedTag } from "./template.js";
import { copyText } from "./clipboard.js";
import { isSupported as fsSupported, saveJsonToProducts, deleteJsonFromProducts } from "./fs_access.js";
import { showUsageModal, usageCount, usageBadge } from "./usage.js";
import { editBadgesHtml } from "./badges.js";
import { extractJans, extractAsin, parseAsins, isValidAsin, extractJansFromUrls, generateAffiliateSearchUrls } from "./affiliate_urls.js";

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
  // 読み込んだデータに "jans": [] 等の空配列があっても編集・保存できるよう正規化
  stripEmptyArrayKeys(data);
  const form = root.querySelector("form");
  // 削除対象は編集中の元ファイルで固定する（画面上の未保存変更に影響されない）
  const originalFile = file;
  const originalTitle = data.title || "(タイトル未設定)";

  // JAN生成パネルの状態。パネル入力には name を付けていないため
  // readForm() には取り込まれない（JSON汚染防止）。jans はここで明示的に反映する。
  // JAN欄を触っていない間は既存の data.jans をそのまま保持し、
  // URLからの逆抽出分を勝手に保存したり、既存 jans を消したりしない。
  const janPanel = { touched: false, invalid: [] };
  const syncJans = () => {
    const { valid, invalid } = extractJans(root.querySelector("#janInput")?.value || "");
    janPanel.invalid = invalid;
    if (!janPanel.touched) return valid;
    if (valid.length) data.jans = valid;
    else delete data.jans;
    return valid;
  };
  const readAll = () => {
    readForm(form, data);
    syncJans();
    // JAN欄未操作時に既存の空配列 jans が残るケース等を保存前にキー省略形へ
    stripEmptyArrayKeys(data);
  };

  // 一覧と同じ状態バッジを編集画面上部に表示し、入力のたびに更新する
  const updateBadges = () => {
    const el = root.querySelector("#editBadges");
    if (el) el.innerHTML = editBadgesHtml(data, isNew ? "" : usageBadge(state, file));
  };

  const refresh = () => {
    readAll();
    updateBadges();
    updateErrors(root, data);
    updatePreviewWithCommon(root, data);
    updateJanPreview(root, data, janPanel);
  };

  form.addEventListener("input", refresh);

  // URL入力欄横の「開く」ボタン: 現在の入力値を新しいタブで開く
  root.querySelectorAll("[data-open-url]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const field = btn.getAttribute("data-open-url");
      const value = (form[field]?.value || "").trim();
      if (!/^https?:\/\//i.test(value)) {
        alert(`${field} に開けるURL（http/https）が入っていません。`);
        return;
      }
      window.open(value, "_blank", "noopener");
    });
  });
  root.querySelector("#janInput").addEventListener("input", () => { janPanel.touched = true; });
  wireJanPanel(root, data, janPanel, readAll, refresh, updateBadges);

  root.querySelector("#btnNormalize").addEventListener("click", () => {
    readAll();
    data.aUrl = normalizeAmazonUrl(stripAffiliateParams(data.aUrl));
    data.yUrl = normalizeUrlLite(stripAffiliateParams(data.yUrl));
    data.rUrl = normalizeUrlLite(stripAffiliateParams(data.rUrl));
    writeForm(form, data);
    updateBadges();
    updateErrors(root, data);
    updatePreviewWithCommon(root, data);
  });

  root.querySelector("#btnExtractAsin")?.addEventListener("click", () => {
    readAll();
    const asin = extractAsin(data.aUrl || "");
    if (!asin) {
      alert("aUrl からASINを抽出できませんでした（Amazon商品ページURLが必要です）。");
      return;
    }
    const current = Array.isArray(data.asins) ? data.asins : [];
    // aUrl のASINを代表（先頭）として入れる
    data.asins = [asin, ...current.filter((a) => a !== asin)];
    writeForm(form, data);
    updateBadges();
    updateErrors(root, data);
    flash(root.querySelector("#btnExtractAsin"), "抽出しました（保存で確定）");
  });

  root.querySelector("#btnCopyTag").addEventListener("click", async () => {
    const fname = currentFilename(root, file);
    const tag = buildEmbedTag(state.manifest.baseUrl, fname);
    const ok = await copyText(tag);
    flash(root.querySelector("#btnCopyTag"), ok ? "コピー済" : "失敗");
  });

  root.querySelector("#btnDownload").addEventListener("click", () => {
    readAll();
    if (!preSaveCheck(root, state, file, data, isNew, janPanel)) return;
    writeForm(form, data);
    data.updatedAt = todayString();
    const errs = validateKattene(data);
    if (errs.length) {
      alert("エラーがあります：\n- " + errs.join("\n- "));
      return;
    }
    writeForm(form, data);
    const fname = currentFilename(root, file);
    if (!isNew && fname !== file) {
      const ok = confirm(
        `ファイル名が「${file}」から「${fname}」に変更されています。\n` +
        "ダウンロードでは新ファイル名で保存されるだけで、旧ファイルは消えません。\n" +
        "旧ファイルの削除と記事内参照の書き換えは別途必要です。このままダウンロードしますか？"
      );
      if (!ok) return;
    }
    downloadJson(fname, data);
  });

  const btnSaveLocal = root.querySelector("#btnSaveLocal");
  if (btnSaveLocal) {
    btnSaveLocal.addEventListener("click", async () => {
      if (!fsSupported()) {
        alert("このブラウザはローカル保存に未対応です（Chrome/Edge推奨）");
        return;
      }

      readAll();
      if (!preSaveCheck(root, state, file, data, isNew, janPanel)) return;
      writeForm(form, data);
      data.updatedAt = todayString();
      const errs = validateKattene(data);
      if (errs.length) {
        alert("エラーがあります：\n- " + errs.join("\n- "));
        return;
      }

      const fname = currentFilename(root, file);
      const renamed = !isNew && fname !== originalFile;
      if (renamed) {
        const usage = usageCount(state, originalFile);
        const usageNote = usage === null
          ? "\n\n⚠ 利用先索引が読み込めていないため、記事から参照されているか確認できません。"
          : usage > 0
            ? `\n\n⚠ このJSONは記事から ${usage}件 参照されています。リネームしてPushすると、参照を書き換えていない記事の商品カードが表示されなくなります。`
            : "\n\n利用先索引では、どの記事からも参照されていません（未使用）。";
        const ok = confirm(
          `ファイル名を変更して保存しますか？\n「${originalFile}」→「${fname}」` +
          usageNote +
          "\n\n保存時に旧ファイルはPCの products フォルダから削除されます。" +
          "\n記事内の参照（data-json）は自動では書き換わりません。"
        );
        if (!ok) return;
      }

      try {
        btnSaveLocal.disabled = true;
        btnSaveLocal.textContent = "保存中…";

        writeForm(form, data);
        const saved = await saveJsonToProducts(fname, data);
        if (renamed) {
          await deleteJsonFromProducts(originalFile);
          const card = (state.cards || []).find((c) => c && c.file === originalFile);
          if (card) { card.file = saved; card.data = structuredClone(data); }
          if (Array.isArray(state.manifest?.files)) {
            state.manifest.files = state.manifest.files.map((f) => (f === originalFile ? saved : f));
          }
          if (state.usageIndex?.usage && state.usageIndex.usage[originalFile]) {
            state.usageIndex.usage[saved] = state.usageIndex.usage[originalFile];
            delete state.usageIndex.usage[originalFile];
          }
        }

        btnSaveLocal.textContent = "保存しました";
        setTimeout(() => {
          btnSaveLocal.textContent = "PCへ保存（products）";
        }, 900);

        alert(
          renamed
            ? `リネームして保存しました：${originalFile} → ${saved}\n\n次に update_manifest.ps1 を実行し、blog-parts をPushしてください。記事内の参照書き換えも忘れずに。`
            : `保存しました：${saved}\n\n次に update_manifest.ps1 を実行してください。`
        );
        if (renamed) location.hash = `#/edit?file=${encodeURIComponent(saved)}`;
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
      readAll();
      data.checkedAt = todayString();
      writeForm(form, data);
      updateBadges();
      updateErrors(root, data);
      flash(btnChecked, "確認済みにしました（保存で確定）");
    });
  }

  root.querySelector("#btnUsage").addEventListener("click", () => {
    if (isNew) { alert("新規作成中のパーツはまだ利用先がありません。"); return; }
    showUsageModal(state, file, data.title || "");
  });

  const btnDeleteJson = root.querySelector("#btnDeleteJson");
  if (btnDeleteJson && !isNew) {
    btnDeleteJson.addEventListener("click", async () => {
      if (!fsSupported()) {
        alert("このブラウザはローカルファイルの削除に未対応です（Chrome/Edge推奨）");
        return;
      }

      const usage = usageCount(state, originalFile);
      let usageNote;
      if (usage === null) {
        usageNote =
          "\n\n⚠ 利用先索引が読み込めていないため、記事から参照されているか確認できません。" +
          "参照中の場合、削除してPushするとその記事の商品カードが表示されなくなります。";
      } else if (usage > 0) {
        usageNote =
          `\n\n⚠ このJSONは記事から ${usage}件 参照されています。` +
          "削除してPushすると、それらの記事の商品カードが表示されなくなります。";
      } else {
        usageNote = "\n\n利用先索引では、どの記事からも参照されていません（未使用）。";
      }

      const ok = confirm(
        `「${originalTitle}」\n(${originalFile})\nをPCの products フォルダから削除しますか？` +
        usageNote +
        `\n\n削除対象は編集中の元ファイル「${originalFile}」です。画面上の未保存の変更は削除対象に影響しません。` +
        "\n削除後は update_manifest.ps1 を実行し、blog-parts をPushしてください。" +
        "PushするまではGitHub上にファイルが残るため、誤って削除した場合は復元できます。" +
        "\n\n本当に削除しますか？"
      );
      if (!ok) return;

      btnDeleteJson.disabled = true;
      btnDeleteJson.textContent = "削除中…";
      try {
        const deleted = await deleteJsonFromProducts(originalFile);

        // 画面側の状態からも除去する（再読み込みなしで一覧に残らないように）
        state.cards = (state.cards || []).filter((c) => c && c.file !== originalFile);
        if (Array.isArray(state.manifest?.files)) {
          state.manifest.files = state.manifest.files.filter((f) => f !== originalFile);
          state.total = state.manifest.files.length;
        }
        state.loaded = state.cards.length;
        state._brandCacheReady = false;
        if (state.usageIndex?.usage) delete state.usageIndex.usage[originalFile];

        alert(
          `削除しました：${deleted}\n\n` +
          "次に update_manifest.ps1 を実行し、GitHub Desktopで blog-parts の削除をCommitしてPushしてください。\n" +
          "PushするまではGitHub上にファイルが残るため、誤って削除した場合は復元できます。"
        );
        location.hash = "#/";
      } catch (e) {
        alert("削除に失敗しました: " + (e?.message || e));
        btnDeleteJson.disabled = false;
        btnDeleteJson.textContent = "このJSONを削除";
      }
    });
  }

  root.querySelector("#btnConfirmDraft")?.addEventListener("click", () => {
    readAll();
    if (!confirm("AI下書きを解除して通常パーツにしますか？\n（status / needsReview を削除し、checkedAt を今日にします。保存で確定します）")) return;
    delete data.status;
    delete data.needsReview;
    data.checkedAt = todayString();
    writeForm(form, data);
    updateBadges();
    updateErrors(root, data);
    root.querySelector(".draft-banner")?.remove();
    flash(root.querySelector("#btnSaveLocal"), "解除しました（保存で確定）");
  });

  root.querySelector("#btnBack").addEventListener("click", () => {
    location.hash = "#/";
  });

  // 初期描画
  writeForm(form, data);
  updateBadges();
  updateErrors(root, data);
  updatePreviewWithCommon(root, data);
  updateJanPreview(root, data, janPanel);
}


/**
 * 保存・ダウンロード前の誤入力チェック。続行してよければ true。
 * - 新規時: ファイル名（デフォルトのまま/形式）はブロック、既存名との重複は強めの確認
 * - アフィリエイト化URL: 変換可能なものは自動変換を提案、変換不可は警告のうえ確認
 */
function preSaveCheck(root, state, file, data, isNew, janPanel = null) {
  stripEmptyArrayKeys(data);
  // asins が空で aUrl が商品ページ形式なら、保存時に自動補完する
  if (!Array.isArray(data.asins) || data.asins.length === 0) {
    const asin = extractAsin(data.aUrl || "");
    if (asin) data.asins = [asin];
  }
  const fnameForCheck = currentFilename(root, file);
  const renamed = !isNew && fnameForCheck !== file;
  if (isNew || renamed) {
    const rawName = (root.querySelector("#filename")?.value || "").trim();
    const nameErrs = validateFilename(rawName);
    if (nameErrs.length) {
      alert("ファイル名を確認してください：\n- " + nameErrs.join("\n- "));
      root.querySelector("#filename")?.focus();
      return false;
    }
    const fname = fnameForCheck;
    const existing = (state.cards || []).find((c) => c && c.file === fname && c.file !== file);
    const inManifest = fname !== file && (state.manifest?.files || []).includes(fname);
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

  if (janPanel?.touched && janPanel.invalid?.length) {
    const ok = confirm(
      "チェックデジットが不正なJAN候補が含まれています（貼り間違いの可能性があります）。\n" +
      janPanel.invalid.map((j) => `- ${j}`).join("\n") +
      "\n\nこれらは生成・保存の対象から外れます。このまま保存しますか？"
    );
    if (!ok) return false;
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

  const headerLeft = `
      <div class="left">
        <label class="small">ファイル名（.json）</label>
        <input id="filename" value="${escapeAttr(file)}" />
        ${isNew ? "" : `<span class="small">変更して保存するとリネームされます（旧ファイルは削除）。記事内の参照は自動では書き換わりません。</span>`}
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
    ${data.status === "ai-draft" ? `
    <div class="draft-banner">
      <b>AI下書き</b>：内容を確認して不足を埋めたら「確認完了にする」を押して保存してください。
      ${Array.isArray(data.needsReview) && data.needsReview.length
        ? `<ul>${data.needsReview.map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ul>` : ""}
      <button type="button" id="btnConfirmDraft">確認完了にする</button>
    </div>` : ""}
    <div class="edit-badges">
      <div class="small">状態バッジ（一覧画面と同じ判定。不足項目はここで確認、編集すると即時更新されます）</div>
      <div id="editBadges" class="badge-row">${editBadgesHtml(data, state && !isNew ? usageBadge(state, file) : "")}</div>
    </div>
    <div id="errors" class="small"></div>

    <form class="form-grid">
      <fieldset class="form-group">
        <legend>基本情報</legend>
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
        <div class="url-row"><input name="imgUrl" value="${escapeAttr(data.imgUrl || "")}" /><button type="button" data-open-url="imgUrl" title="入力欄のURLを新しいタブで開く">開く</button></div>
      </div>

      </fieldset>

      ${buildJanPanelHtml(data, isNew)}

      <fieldset class="form-group form-group-amazon">
        <legend>Amazon</legend>

      <div class="row-1col">
        <label class="small">aUrl（Amazon）</label><br>
        <div class="url-row"><input name="aUrl" value="${escapeAttr(data.aUrl || "")}" /><button type="button" data-open-url="aUrl" title="入力欄のURLを新しいタブで開く">開く</button></div>
      </div>


      <div class="row-1col">
        <label class="small">aShortUrl（Amazonショートリンク。モバイル表示で使用、ディープリンク用）</label><br>
        <input name="aShortUrl" value="${escapeAttr(data.aShortUrl || "")}" placeholder="空欄ならキー削除" />
      </div>
      <div class="row-dates">
        <div>
          <label class="small">aShortIssuedAt（発行日）</label><br>
          <input name="aShortIssuedAt" value="${escapeAttr(data.aShortIssuedAt || "")}" placeholder="YYYY-MM-DD" />
        </div>
        <div>
          <label class="small">aShortSourceAsin（発行時点のASIN）</label><br>
          <input name="aShortSourceAsin" value="${escapeAttr(data.aShortSourceAsin || "")}" />
        </div>
      </div>
      <div class="row-1col">
        <label class="small">asins（Amazon ASIN、1行に1つ・先頭が代表。将来のAPI画像取得用）</label>
        <button type="button" id="btnExtractAsin">aUrlから抽出</button><br>
        <textarea name="asins" rows="2" placeholder="例: B0FBRC274P">${escapeHtml(Array.isArray(data.asins) ? data.asins.join("\n") : "")}</textarea>
      </div>

      </fieldset>

      <fieldset class="form-group form-group-yahoo">
        <legend>Yahoo!ショッピング</legend>
      <div class="row-1col">
        <label class="small">yUrl（Yahoo）</label><br>
        <div class="url-row"><input name="yUrl" value="${escapeAttr(data.yUrl || "")}" /><button type="button" data-open-url="yUrl" title="入力欄のURLを新しいタブで開く">開く</button></div>
      </div>


      <div class="row-1col">
        <label class="small">yShortUrl（Yahooショートリンク。保管用、表示には使わない）</label><br>
        <input name="yShortUrl" value="${escapeAttr(data.yShortUrl || "")}" placeholder="空欄ならキー削除" />
      </div>
      <div class="row-dates">
        <div>
          <label class="small">yShortIssuedAt（発行日）</label><br>
          <input name="yShortIssuedAt" value="${escapeAttr(data.yShortIssuedAt || "")}" placeholder="YYYY-MM-DD" />
        </div>
        <div>
          <label class="small">yShortSourceUrl（発行時点の生URL）</label><br>
          <input name="yShortSourceUrl" value="${escapeAttr(data.yShortSourceUrl || "")}" />
        </div>
      </div>
      </fieldset>

      <fieldset class="form-group form-group-rakuten">
        <legend>楽天市場</legend>
      <div class="row-1col">
        <label class="small">rUrl（楽天）</label><br>
        <div class="url-row"><input name="rUrl" value="${escapeAttr(data.rUrl || "")}" /><button type="button" data-open-url="rUrl" title="入力欄のURLを新しいタブで開く">開く</button></div>
      </div>


      <div class="row-1col">
        <label class="small">rShortUrl（楽天ショートリンク。保管用、表示には使わない。発行後10年で成果対象外）</label><br>
        <input name="rShortUrl" value="${escapeAttr(data.rShortUrl || "")}" placeholder="空欄ならキー削除" />
      </div>
      <div class="row-dates">
        <div>
          <label class="small">rShortIssuedAt（発行日）</label><br>
          <input name="rShortIssuedAt" value="${escapeAttr(data.rShortIssuedAt || "")}" placeholder="YYYY-MM-DD" />
        </div>
        <div>
          <label class="small">rShortSourceUrl（発行時点の生URL）</label><br>
          <input name="rShortSourceUrl" value="${escapeAttr(data.rShortSourceUrl || "")}" />
        </div>
      </div>
      </fieldset>

      <fieldset class="form-group">
        <legend>分類・説明・管理</legend>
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

      <div class="row-1col">
        <label class="small">needsReview（AI下書きの要確認事項、1行に1つ）</label><br>
        <textarea name="needsReview" rows="2">${escapeHtml(Array.isArray(data.needsReview) ? data.needsReview.join("\n") : "")}</textarea>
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
      </fieldset>
    </form>

    <div class="primary-actions">
      <button type="button" id="btnNormalize">URL正規化</button>
      <button type="button" id="btnCopyTag">埋め込みタグをコピー</button>
      <button type="button" id="btnUsage">利用先記事確認</button>
      <button type="button" id="btnDownload">JSONをダウンロード</button>
      <button type="button" id="btnSaveLocal">PCへ保存（products）</button>
      ${isNew ? "" : `<button type="button" id="btnDeleteJson" class="btn-danger">このJSONを削除</button>`}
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
    else if ((k === "updatedAt" || k === "checkedAt" || k === "category"
        || k === "aShortUrl" || k === "aShortIssuedAt" || k === "aShortSourceAsin"
        || k === "yShortUrl" || k === "yShortIssuedAt" || k === "yShortSourceUrl"
        || k === "rShortUrl" || k === "rShortIssuedAt" || k === "rShortSourceUrl")
        && String(v).trim() === "") delete data[k];
    else if (k === "asins") {
      const { all } = parseAsins(v);
      if (all.length) data.asins = all; else delete data.asins;
    }
    else if (k === "needsReview") {
      const items = String(v).split("\n").map((t) => t.trim()).filter(Boolean);
      if (items.length) data.needsReview = items; else delete data.needsReview;
    }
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
  if (form.asins) form.asins.value = Array.isArray(data.asins) ? data.asins.join("\n") : "";
  form.yUrl.value = data.yUrl || "";
  form.rUrl.value = data.rUrl || "";
  for (const k of ["aShortUrl", "aShortIssuedAt", "aShortSourceAsin",
      "yShortUrl", "yShortIssuedAt", "yShortSourceUrl",
      "rShortUrl", "rShortIssuedAt", "rShortSourceUrl"]) {
    if (form[k]) form[k].value = data[k] || "";
  }
  form.desc.value = data.desc || "";
  if (form.needsReview) form.needsReview.value = Array.isArray(data.needsReview) ? data.needsReview.join("\n") : "";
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

// ===== JANから検索URLを生成パネル =====
// パネル内の入力には name を付けない（readForm が data に取り込まないため）。
// jans の保存は wire() 側の syncJans() が明示的に行う。

const JAN_FIELDS = [
  { field: "aUrl", label: "aUrl（Amazon）", checkId: "janApplyAUrl" },
  { field: "yUrl", label: "yUrl（Yahoo）", checkId: "janApplyYUrl" },
  { field: "rUrl", label: "rUrl（楽天）", checkId: "janApplyRUrl" },
];

function buildJanPanelHtml(data, isNew) {
  const initialJans = Array.isArray(data.jans) && data.jans.length
    ? data.jans
    : extractJansFromUrls(data);
  const initialAsin = (Array.isArray(data.asins) && data.asins[0]) || extractAsin(data.aUrl || "");
  return `
      <details class="jan-panel" ${isNew ? "open" : ""}>
        <summary>JANから検索URLを生成</summary>
        <div class="jan-panel-body">
          <div class="row-1col">
            <label class="small">JANコード（1行に1つ、メーカー公式の表の貼り付け可）</label><br>
            <textarea id="janInput" rows="4" placeholder="例: C3000MHG 4969363048202">${escapeHtml(initialJans.join("\n"))}</textarea>
            <div id="janStatus" class="small"></div>
          </div>
          <div class="jan-panel-row">
            <div>
              <label class="small">ASIN（任意、分かればAmazonは商品ページ優先）</label><br>
              <input id="janAsin" value="${escapeAttr(initialAsin)}" placeholder="例: B0FBRC274P" />
            </div>
            <div>
              <label class="small">Yahoo用追加キーワード（JANが無い場合のみ）</label><br>
              <input id="janExtraKeyword" placeholder="例: スピニングリール" />
            </div>
            <div>
              <label class="small">除外語（JANが無い場合のみ、読点・カンマ区切り）</label><br>
              <input id="janExcludeWords" placeholder="例: ジェノス、GENOS" />
            </div>
          </div>
          <div class="small">JANがあれば3モールともJANから生成します（Yahooは ?jan= カンマ区切りのOR検索）。追加キーワード／除外語はJANが無い場合のYahoo・楽天の商品名検索用で、商品名は title 欄を使います（title の「各機種」等が出品に無い語だと0件になることがあります）。</div>
          <div id="janPreview" class="jan-preview"></div>
          <div>
            <button type="button" id="btnApplyJanUrls">チェックした欄に反映</button>
            <span class="small">反映と同時に、有効なJANは jans として保存対象になります（空にすると jans は削除）。</span>
          </div>
        </div>
      </details>`;
}

function readJanPanelInput(root, data) {
  const { valid, invalid } = extractJans(root.querySelector("#janInput")?.value || "");
  const excludeWords = String(root.querySelector("#janExcludeWords")?.value || "")
    .split(/[、,\s]+/).map((w) => w.trim()).filter(Boolean);
  return {
    valid,
    invalid,
    generated: generateAffiliateSearchUrls({
      jans: valid,
      asin: root.querySelector("#janAsin")?.value || "",
      name: data.title || "",
      extraKeyword: root.querySelector("#janExtraKeyword")?.value || "",
      excludeWords,
    }),
  };
}

function updateJanPreview(root, data, janPanel) {
  const statusEl = root.querySelector("#janStatus");
  const previewEl = root.querySelector("#janPreview");
  if (!statusEl || !previewEl) return;

  const { valid, invalid, generated } = readJanPanelInput(root, data);
  janPanel.invalid = invalid;
  janPanel.generated = generated;

  const status = [`検出: JAN ${valid.length}件`];
  if (invalid.length) {
    status.push(`⚠ チェックデジット不正 ${invalid.length}件（生成対象外）: ${invalid.join(", ")}`);
  }
  if (!data.title && valid.length === 0) {
    status.push("⚠ title が空のため、商品名を使う生成ができません");
  }
  statusEl.textContent = status.join("　");

  // チェックボックスの状態は再描画をまたいで保持する。
  // 初回だけ、aUrl が dp/ASIN 形式なら上書き保護のため外しておく。
  const prevChecked = {};
  for (const { field, checkId } of JAN_FIELDS) {
    const el = root.querySelector(`#${checkId}`);
    if (el) prevChecked[field] = el.checked;
  }
  const protectAUrl = Boolean(extractAsin(data.aUrl || ""))
    && generated.aUrl !== (data.aUrl || "");

  previewEl.innerHTML = JAN_FIELDS.map(({ field, label, checkId }) => {
    const url = generated[field] || "";
    const current = data[field] || "";
    const checked = field in prevChecked
      ? prevChecked[field]
      : !(field === "aUrl" && protectAUrl);
    const diff = !url
      ? `<span class="badge">生成不可</span>`
      : url === current
        ? `<span class="badge badge-ok">現在値と同じ</span>`
        : current
          ? `<span class="badge badge-old">現在値と異なる</span>`
          : `<span class="badge badge-usage">現在値は空</span>`;
    const protectNote = field === "aUrl" && protectAUrl && !checked
      ? ` <span class="small">（既存のdp/ASINを保護中。反映するにはチェック）</span>`
      : "";
    return `
      <div class="jan-preview-row">
        <label><input type="checkbox" id="${checkId}" ${checked ? "checked" : ""} ${url ? "" : "disabled"}> ${label}</label>
        ${diff}${protectNote}<br>
        ${url
          ? `<span class="jan-preview-url">${escapeHtml(url)}</span> <a href="${escapeAttr(url)}" target="_blank" rel="noopener noreferrer">開く</a>`
          : `<span class="small">（JAN・ASIN・title のいずれかが必要です）</span>`}
      </div>`;
  }).join("");
}

function wireJanPanel(root, data, janPanel, readAll, refresh, updateBadges = () => {}) {
  // パネルの単行入力でEnterを押してもフォーム送信（再読み込み）しないようにする
  for (const id of ["#janAsin", "#janExtraKeyword", "#janExcludeWords"]) {
    root.querySelector(id)?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") e.preventDefault();
    });
  }
  root.querySelector("#btnApplyJanUrls").addEventListener("click", () => {
    readAll();
    const { valid, generated } = readJanPanelInput(root, data);
    const changes = [];
    for (const { field, label, checkId } of JAN_FIELDS) {
      const checked = root.querySelector(`#${checkId}`)?.checked;
      if (checked && generated[field] && generated[field] !== (data[field] || "")) {
        changes.push({ field, label, url: generated[field] });
      }
    }
    const panelAsin = String(root.querySelector("#janAsin")?.value || "").trim().toUpperCase();
    const asinToAdd = isValidAsin(panelAsin)
      && !(Array.isArray(data.asins) && data.asins.includes(panelAsin))
      ? panelAsin : "";
    const jansBefore = Array.isArray(data.jans) ? data.jans.join(",") : "";
    const jansAfter = valid.join(",");
    const jansChange = jansBefore !== jansAfter;

    if (!changes.length && !jansChange && !asinToAdd) {
      alert("反映する変更がありません（チェックした欄は現在値と同じか、生成不可です）。");
      return;
    }
    const lines = changes.map((c) => `- ${c.label}\n  → ${c.url}`);
    if (jansChange) {
      lines.push(valid.length
        ? `- jans に ${valid.length}件を保存: ${valid.join(", ")}`
        : "- jans を削除（JAN欄が空のため）");
    }
    if (asinToAdd) lines.push(`- asins の先頭に ${asinToAdd} を追加`);
    if (!confirm("以下の欄を変更します。よろしいですか？\n\n" + lines.join("\n"))) return;

    janPanel.touched = true;
    for (const c of changes) data[c.field] = c.url;
    if (valid.length) data.jans = valid;
    else delete data.jans;
    if (asinToAdd) {
      data.asins = [asinToAdd, ...(Array.isArray(data.asins) ? data.asins : [])];
    }

    const form = root.querySelector("form");
    writeForm(form, data);
    updateBadges();
    updateErrors(root, data);
    updatePreviewWithCommon(root, data);
    updateJanPreview(root, data, janPanel);
    flash(root.querySelector("#btnApplyJanUrls"), "反映しました（保存で確定）");
  });
}
