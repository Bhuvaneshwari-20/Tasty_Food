// Materials of type COVER (packing covers): bought and stocked in kg, never lab tested.
async function coverIds(db, materialIds) {
  const ids = [...new Set((materialIds || []).filter(Boolean))];
  const out = new Set();
  if (!ids.length) return out;
  const [rows] = await db.query("SELECT id FROM materials WHERE material_type = 'COVER' AND id IN (?)", [ids]);
  rows.forEach((r) => out.add(r.id));
  return out;
}
module.exports = { coverIds };