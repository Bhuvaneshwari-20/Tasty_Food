// Excel of the New Pre Sensory Plan popup. The plan does not exist yet, so the file only FILLS the form: sample grams, cooking notes and the
// three moisture weights. Nothing is saved until "Save plan & take sample" is pressed.
import * as XLSX from 'xlsx';
import { add } from './excelTemplate';

const HEAD = ['Material ID', 'Material Code', 'Material Name', 'Sample (g)', 'Tare Weight (g)', 'Raw Material Weight (g)', 'After Drying Tare Weight (g)', 'Cooking Observations'];
const NUM = [[3, 'g'], [4, 'tare_g'], [5, 'raw_g'], [6, 'dried_g']];
const text = (x) => (x === undefined || x === null ? '' : String(x).trim());
const num = (x) => (text(x) === '' ? '' : Number(x));

export function buildNewPlan(recipe, rows, moist, cook) {
  const wb = XLSX.utils.book_new();
  add(wb, 'Instructions', [['New Pre Sensory Plan', recipe.recipe_no], [],
    ['Fill the Pre Sensory sheet. Do not change the headers, Material ID, Material Code or Material Name.'],
    ['Tare Weight = dish + raw material before drying. Raw Material Weight = the sample alone. After Drying Tare Weight = dish + dried material.'],
    ['The moisture weights and Cooking Observations may stay blank and be filled later.'],
    ['Uploading only fills the form. Check it, then press "Save plan & take sample".']]);
  add(wb, 'Pre Sensory', [HEAD, ...recipe.ingredients.map((i) => {
    const m = moist[i.material_id] || {};
    return [i.material_id, i.material_code, i.material_name, num((rows[i.material_id] || {}).g), num(m.tare_g), num(m.raw_g), num(m.dried_g), cook[i.material_id] || ''];
  })]);
  add(wb, '_Meta', [['new_plan', recipe.id]]);
  wb.Workbook = { Sheets: wb.SheetNames.map((n) => ({ Hidden: n === '_Meta' ? 1 : 0 })) };
  return wb;
}
export const downloadNewPlan = (recipe, rows, moist, cook) =>
  XLSX.writeFile(buildNewPlan(recipe, rows, moist, cook), `pre-sensory-plan-${String(recipe.recipe_no).replace(/[^A-Za-z0-9_-]+/g, '-')}.xlsx`);

// -> { material_id: { g, tare_g, raw_g, dried_g, cook } } with only the filled cells. Throws with every mistake of the file.
export function readNewPlan(buffer, recipe) {
  const wb = XLSX.read(buffer, { type: 'array' });
  const meta = wb.Sheets._Meta ? XLSX.utils.sheet_to_json(wb.Sheets._Meta, { header: 1 })[0] || [] : [];
  if (meta[0] !== 'new_plan' || !wb.Sheets['Pre Sensory']) throw new Error('This is not the Excel template of this popup. Press Excel Template here and fill that file');
  if (Number(meta[1]) !== Number(recipe.id)) throw new Error('This file belongs to another product or recipe version. Download the template again');
  const [head = [], ...rows] = XLSX.utils.sheet_to_json(wb.Sheets['Pre Sensory'], { header: 1, defval: '', blankrows: true });
  if (HEAD.some((h, i) => text(head[i]) !== h)) throw new Error('The headers were changed. Download the template again');
  const out = {}; const bad = [];
  rows.forEach((r, i) => {
    if (r.every((x) => text(x) === '')) return;
    const at = `Row ${i + 2}`;
    const mat = recipe.ingredients.find((m) => Number(m.material_id) === Number(r[0]));
    if (!mat || text(r[2]) !== text(mat.material_name)) { bad.push(`${at}: the material does not match this recipe`); return; }
    if (out[mat.material_id]) { bad.push(`${at}: ${mat.material_name} is there twice`); return; }
    const o = {};
    NUM.forEach(([k, key]) => {
      const x = text(r[k]);
      if (x === '') return;
      if (Number.isFinite(Number(x)) && Number(x) > 0) o[key] = x; else bad.push(`${at}, ${HEAD[k]}: "${x}" must be a number more than 0`);
    });
    const c = text(r[7]);
    if (c.length > 500) bad.push(`${at}: Cooking Observations can be at most 500 characters`); else if (c) o.cook = c;
    out[mat.material_id] = o;
  });
  if (bad.length) throw new Error(`Nothing was filled. ${bad.join('. ')}`);
  return Object.fromEntries(Object.entries(out).filter(([, o]) => Object.keys(o).length));
}
