// The Sieve sheet is drawn as one BLOCK per Lab Test (excelTemplate.js addSieve), not as "one header row + rows".
// This turns those blocks into the flat { headers, rows } the server checks (labExcelService.plan).
//   block row 0 : Lab Test ID | id | Test No | no | PO Number | po | Material Name | name
//   block row 1 : Default Code | code | Actual Material Code | code | Sieve Sample Weight (g) | g | Result | r | Observations | text
//   block row 2-3 : table headings
//   block row 4.. : one row per mesh (col A mesh, col E retained gms, col L = BD on the first row), then Total / Average
const text = (x) => (x === undefined || x === null ? '' : String(x).trim());

export function parseSieveGrid(grid) {
  const tops = [];
  grid.forEach((r, i) => { if (text(r && r[0]) === 'Lab Test ID') tops.push(i); });
  const meshes = new Set();
  const rows = tops.map((top, b) => {
    const end = b + 1 < tops.length ? tops[b + 1] : grid.length;
    const a = grid[top] || []; const c = grid[top + 1] || [];
    const values = {
      'Lab Test ID': a[1], 'Test No': a[3], 'PO Number': a[5], 'Material Name': a[7],
      'Default Code (suggestion)': c[1], 'Actual Material Code': c[3], 'Sieve Sample Weight (g)': c[5], Result: c[7], Observations: c[9],
    };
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
  const headers = ['Lab Test ID', 'Test No', 'PO Number', 'Material Name', 'Default Code (suggestion)', 'Actual Material Code', 'Sieve Sample Weight (g)',
    ...[...meshes].sort((x, y) => x - y).map((m) => `Mesh ${m} Retained (g)`), 'BD (Bulk Density)', 'Result', 'Observations'];
  return { headers, rows };
}