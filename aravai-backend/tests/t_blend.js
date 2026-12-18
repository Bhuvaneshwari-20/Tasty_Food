require('/home/claude/testrun/node_modules/dotenv').config({ path: '/home/claude/testrun/.env' });
const { pool } = require('/home/claude/testrun/src/config/db');
const ls = require('/home/claude/testrun/src/services/labSampleService');
const rl = require('/home/claude/testrun/src/services/recipeLabService');
(async () => {
  const out = [];
  const ck = (n, ok, info) => { out.push([n, !!ok]); console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok ? '' : ' -> ' + JSON.stringify(info))); };
  const a = await ls.requiredBlendTests(pool, 16, 6);
  ck('A1 after-blending tests of batch 6 come from its snapshot (Moisture + Sieve)', JSON.stringify(a).includes('MOISTURE') && JSON.stringify(a).includes('SIEVE') && !JSON.stringify(a).includes('COOKING'), a);
  const b = await ls.requiredBlendTests(pool, 16, 5);
  ck('A2 batch 5 (made before the change) needs no after-blending test', Array.isArray(b) ? b.length === 0 : JSON.stringify(b) === '[]', b);
  const f = await rl.batchFlags(pool, 1);
  ck('A3 legacy batch without snapshot -> null (old product/material rules)', f === null, f);
  const f5 = await rl.batchFlags(pool, 5);
  ck('A4 batch 5 keeps POST_BATCH_MOISTURE gate from its snapshot', f5 && f5.POST_BATCH_MOISTURE, f5);
  require('fs').writeFileSync('/home/claude/tools/res_bl.json', JSON.stringify(out));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
