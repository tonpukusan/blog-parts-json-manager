export function validateKattene(data) {
  const errs = [];
  if (!data.title) errs.push("title が必須です");
  if (!data.imgUrl) errs.push("imgUrl が必須です");
  if (!data.aUrl) errs.push("aUrl が必須です");
  if (data.btnStyle && !["__one","__two","__three","__four","__five"].includes(data.btnStyle)) {
    errs.push("btnStyle が許容値ではありません");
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
