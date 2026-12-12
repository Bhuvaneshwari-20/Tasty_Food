// Extra tests of a PURCHASED raw material (turmeric / chilli / pepper powder bought from the vendor), same notebook formulas as the after-blending tests.
// Keep the name rules and required fields the same as the app (src/components/lab/SpecialTests.js).
const F = require('./labFormulas');

const RULES = [
  [/turmeric|tumeric|manjal/i, ['CURCUMIN']],
  [/chill?[iy]|milagai/i, ['HEAT', 'COLOUR']],
  [/pepper|milagu/i, ['PIPERINE']],
];
const NEED = { CURCUMIN: ['absorbance', 'sample_g', 'dilution', 'e1'], HEAT: ['b248', 'd248', 'b296', 'd296'], COLOUR: ['absorbance', 'sample_g'], PIPERINE: ['absorbance', 'sample_g', 'dilution'] };
const NAMES = { CURCUMIN: 'Curcumin', HEAT: 'Heat', COLOUR: 'ASTA colour', PIPERINE: 'Piperine' };
const filled = (x) => x !== undefined && x !== null && String(x).trim() !== '';

const specialTypes = (name) => RULES.filter(([re]) => re.test(name || '')).flatMap(([, types]) => types);

function calc(type, x) {
  if (type === 'CURCUMIN') return F.curcumin(x);
  if (type === 'HEAT') return F.heat(x);
  if (type === 'COLOUR') return F.colour(x);
  const std = F.piperineStandard((x.standard || []).filter((r) => filled(r.absorbance)));
  return { ...std, ...F.piperine({ ...x, e1_avg: std.e1_avg }) };
}

// -> { results, missing: [test names not completely entered] }
function evaluate(types, inputs) {
  const results = {}; const missing = [];
  for (const type of types) {
    const x = (inputs && inputs[type]) || {};
    const complete = NEED[type].every((k) => filled(x[k])) && (type !== 'PIPERINE' || (x.standard || []).some((r) => filled(r.absorbance)));
    if (complete) results[type] = calc(type, x); else missing.push(NAMES[type]);
  }
  return { results, missing };
}

module.exports = { specialTypes, evaluate };
