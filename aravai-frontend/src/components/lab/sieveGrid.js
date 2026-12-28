// The Sieve sheet is drawn as one BLOCK per Lab Test (excelTemplate.js addSieve), not as "one header row + rows".
// This turns those blocks into the flat { headers, rows } the server checks (labExcelService.plan).
//   block row 0 : Lab Test ID | id | Test No | no | PO Number | po | Material Name | name
//   block row 1 : Default Code | code | Actual Material Code | code | Sieve Sample Weight (g) | g | Result | r | Observations | text
//   block row 2-3 : table headings
//   block row 4.. : one row per mesh (col A mesh, col E retained gms, col L = BD on the first row), then Total / Average
const text = (x) => (x === undefined || x === null ? '' : String(x).trim());

// Works for every lab file: the names of the heading cells are read from the block itself (Lab Test ID / Sample ID ...).
const FIRST = ['Lab Test ID', 'Sample ID'];

export function parseSieveGrid(grid) {
  const tops = [];
  grid.forEach((r, i) => { if (FIRST.includes(text(r && r[0]))) tops.push(i); });
  const meshes = new Set(); const heads = new Set();
  const rows = tops.map((top, b) => {
    const end = b + 1 < tops.length ? tops[b + 1] : grid.length;
    const a = grid[top] || []; const c = grid[top + 1] || [];
    const values = {};
    for (const r of [a, c]) for (let k = 0; k < 10; k += 2) if (text(r[k])) { values[text(r[k])] = r[k + 1]; heads.add(text(r[k])); }
    let bd = '';
    for (let i = top + 4; i < end; i += 1) {
      const r = grid[i] || [];
      const mesh = text(r[0]);
      if (!/^\d+$/.test(mesh)) break;                       // Total / Average / blank line ends the mesh table
      meshes.add(Number(mesh));
      values[`Mesh ${mesh} Retained (g)`] = r[4];
      if (text(r[11]) !== '') bd = r[11];
    }
    values['BD (Bulk Density)'] = bd;
    return { row: top + 1, values };
  });
  const headers = [...heads, ...[...meshes].sort((x, y) => x - y).map((m) => `Mesh ${m} Retained (g)`), 'BD (Bulk Density)'];
  return { headers, rows };
}