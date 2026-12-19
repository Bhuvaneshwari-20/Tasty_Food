// Which User & Access module governs a lab test, and the name shown on screens / alerts.
// One place, so the API check, the approval queue and the notifications always agree.
//   lab_tests.stage        RAW_MATERIAL | PRE_BATCH | POST_BATCH | SAMPLE | FINISHED_PRODUCT
//   lab_samples.stage      PURCHASE | POST_BATCH | POST_BLEND      (for stage = SAMPLE)
//   lab_tests.test_type    PRE_BATCH: COOKING | MOISTURE | NULL (old combined test)   SAMPLE: MOISTURE | COOKING | POST_SENSORY | SIEVE | ...
const NAME = {
  lab_raw: 'Raw Material Lab Test',
  lab_pre_cooking: 'Pre-Sensory Cooking',
  lab_pre_moisture: 'Pre-Sensory Moisture',
  lab_post_batch_moisture: 'Post-Batch Moisture',
  lab_post_sensory: 'Post-Sensory',
  lab_post_sensory_moisture: 'Post-Sensory Moisture',
  lab_after_blend: 'After-Blending Test',
  qc: 'Final QC',
};
const TYPE_NAME = { SIEVE: 'Sieve Test', BULK_DENSITY: 'Bulk Density', COLOUR: 'Colour / ASTA', HEAT: 'Heat Test', CURCUMIN: 'Curcumin', PIPERINE: 'Piperine', MOISTURE: 'Moisture', COOKING: 'Cooking', POST_SENSORY: 'Post-Sensory' };

// t: lab_tests row (+ sample_stage when stage = SAMPLE)
function moduleOf(t) {
  const type = String(t.test_type || '').toUpperCase();
  switch (t.stage) {
    case 'RAW_MATERIAL': return 'lab_raw';
    case 'PRE_BATCH': return type === 'MOISTURE' ? 'lab_pre_moisture' : 'lab_pre_cooking';   // NULL (old combined test) follows Cooking
    case 'POST_BATCH': return 'lab_post_batch_moisture';
    case 'FINISHED_PRODUCT': return 'qc';
    case 'SAMPLE':
      if (t.sample_stage === 'PURCHASE') return 'lab_raw';
      if (t.sample_stage === 'POST_BATCH') return 'lab_post_batch_moisture';
      if (type === 'MOISTURE') return 'lab_post_sensory_moisture';
      if (type === 'COOKING' || type === 'POST_SENSORY') return 'lab_post_sensory';
      return 'lab_after_blend';
    default: return 'qc';
  }
}
function nameOf(t) {
  const m = moduleOf(t);
  if (m === 'lab_after_blend' || (m === 'lab_raw' && t.stage === 'SAMPLE')) {
    const tn = TYPE_NAME[String(t.test_type || '').toUpperCase()];
    return tn ? `${tn} (${m === 'lab_raw' ? 'Raw Material' : 'After Blending'})` : NAME[m];
  }
  if (t.stage === 'PRE_BATCH' && !t.test_type) return 'Pre-Sensory (Cooking + Moisture)';
  return NAME[m];
}

// lab_tests row with the sample stage, material / product names. lock = FOR UPDATE on the test row.
async function loadTest(db, id, lock = false) {
  const [[t]] = await db.query(`SELECT * FROM lab_tests WHERE id = ?${lock ? ' FOR UPDATE' : ''}`, [id]);
  if (!t) return null;
  if (t.stage === 'SAMPLE' && t.sample_id) {
    const [[s]] = await db.query('SELECT stage FROM lab_samples WHERE id = ?', [t.sample_id]);
    t.sample_stage = s ? s.stage : null;
  }
  t.module = moduleOf(t);
  t.test_name = nameOf(t);
  return t;
}

module.exports = { NAME, TYPE_NAME, moduleOf, nameOf, loadTest };
