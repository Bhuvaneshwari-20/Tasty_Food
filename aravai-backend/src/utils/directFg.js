// Semiya and Asafoetida items (and covers / packing material):
//   - no lab test is needed before GRN
//   - when the material is linked to a pack size (jw_asa_material), its GRN goes straight into Finished Goods
const NO_LAB = /semiya|semia\b|vermicelli|asaf|asof|perungayam|\bhing\b|\bcovers?\b|packing|packaging/i;

// Set of material ids that need no lab test (decided by material / category name, or by the pack link)
async function labFree(db, materialIds) {
  const ids = [...new Set(materialIds.filter(Boolean))];
  if (!ids.length) return new Set();
  const [rows] = await db.query(
    `SELECT m.id, m.material_name, c.category_name, l.material_id AS linked
       FROM materials m LEFT JOIN material_categories c ON c.id = m.category_id
       LEFT JOIN jw_asa_material l ON l.material_id = m.id WHERE m.id IN (?)`, [ids]);
  return new Set(rows.filter((r) => r.linked || NO_LAB.test(r.material_name || '') || NO_LAB.test(r.category_name || '')).map((r) => r.id));
}

// Map material_id -> the Finished Goods pack it becomes
// Map material_id -> the Finished Goods pack it becomes
// Asafoetida (BOUGHT_OUT) is left out, so its GRN waits in Label Status
async function packLinks(db, materialIds) {
  const ids = [...new Set(materialIds.filter(Boolean))];
  if (!ids.length) return new Map();
  const [rows] = await db.query(
    `SELECT l.material_id, l.packing_rate_id, l.packs_per_unit, p.product_name, p.product_type, r.packing_size_label
       FROM jw_asa_material l JOIN product_packing_rates r ON r.id = l.packing_rate_id
       JOIN product_master p ON p.id = r.product_id
      WHERE l.material_id IN (?) AND p.product_type <> 'BOUGHT_OUT'`, [ids]);
  return new Map(rows.map((x) => [x.material_id, { ...x, packs_per_unit: Number(x.packs_per_unit) }]));
}
const isBoxUnit = (unit) => /box|carton|case/i.test(String(unit || ''));

module.exports = { labFree, packLinks, isBoxUnit };
