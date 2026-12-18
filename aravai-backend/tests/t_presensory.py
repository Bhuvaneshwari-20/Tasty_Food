import json, subprocess, urllib.request, urllib.error
BASE = 'http://127.0.0.1:4555/api/v1'
TOK = open('/home/claude/testrun/tok').read().strip()
R = []
def call(m, p, body=None):
    req = urllib.request.Request(BASE + p, method=m, headers={'Authorization': 'Bearer ' + TOK, 'Content-Type': 'application/json'},
                                 data=json.dumps(body).encode() if body is not None else None)
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b'{}')
def sql(q):
    return subprocess.run(['mysql', '-uroot', 'new_masala', '-N', '-e', q], capture_output=True, text=True).stdout.strip()
def check(name, ok, info=''):
    R.append((name, bool(ok))); print(('PASS ' if ok else 'FAIL ') + name + ('' if ok else '  -> ' + str(info)[:400]))

def stock(mid): return float(sql(f"SELECT COALESCE(SUM(remaining_qty),0) FROM stock_lots WHERE material_id={mid} AND status='ACTIVE'"))

call('PUT', '/recipes/29/lab-tests', {'tests': {'PRE_SENSORY': True, 'PRE_SENSORY_MOISTURE': True, 'POST_BATCH_MOISTURE': True, 'SIEVE': False, 'MOISTURE': False}})
# ---- recipe 29 = briyani masala (clove 2, pepper 1): PRE_SENSORY + PRE_SENSORY_MOISTURE + POST_BATCH_MOISTURE
c0, p0 = stock(2), stock(1)
s, d = call('POST', '/prebatch', {'product_id': 16, 'recipe_id': 29, 'items': [
    {'material_id': 2, 'sample_qty': 20, 'sample_unit': 'GRAM', 'observations': 'Good aroma, no foreign matter',
     'tare_weight_g': 30, 'total_weight_g': 35, 'final_weight_g': 34.5},
    {'material_id': 1, 'sample_qty': 15, 'sample_unit': 'GRAM'}]})
check('PS1 plan saved with sample, cooking notes and moisture in one popup', s in (200, 201), d)
plan = d.get('data') or {}
pid = plan.get('id')
check('PS2 clove stock reduced by 20 g', abs(c0 - stock(2) - 0.020) < 1e-6, (c0, stock(2)))
check('PS3 pepper stock reduced by 15 g', abs(p0 - stock(1) - 0.015) < 1e-6, (p0, stock(1)))
tests = sql(f"SELECT t.id, t.result, COALESCE(t.moisture_pct,''), COALESCE(t.observations,'') FROM lab_tests t JOIN prebatch_samples s ON s.lab_test_id=t.id JOIN prebatch_plan_items i ON i.id=s.item_id WHERE i.plan_id={pid} ORDER BY i.material_id DESC").split('\n')
rows = [x.split('\t') for x in tests]
check('PS4 a NEW test per material for this plan, result PENDING (no automatic PASS, even though clove lot passed before)',
      len(rows) == 2 and all(r[1] == 'PENDING' for r in rows), rows)
clove_t, pep_t = int(rows[0][0]), int(rows[1][0])
check('PS5 clove moisture worked out 10% and observations stored', rows[0][2] == '10.00' and 'aroma' in rows[0][3], rows[0])
s, d = call('PUT', f'/lab-tests/{pep_t}/results', {'result': 'PASS', 'observations': 'ok'})
check('PS6 PASS refused when moisture not entered (recipe needs Pre-Sensory moisture)', s >= 400, (s, d.get('message')))
s, d = call('PUT', f'/lab-tests/{pep_t}/results', {'tare_weight_g': 30, 'total_weight_g': 40, 'final_weight_g': 39.2, 'observations': 'Pungent, ok'})
check('PS7 cooking + moisture filled later from Open test (saved, still PENDING)', s == 200 and d['data']['result'] == 'PENDING', (s, d.get('message'), d.get('data', {}).get('result')))
s, d = call('PUT', f'/lab-tests/{pep_t}/results', {'result': 'PASS'})
check('PS8 PASS accepted after sample + moisture', s == 200 and d['data']['result'] == 'PASS', (s, d.get('message')))
s, d = call('PUT', f'/lab-tests/{clove_t}/results', {'result': 'PASS'})
check('PS9 clove PASS', s == 200, (s, d.get('message')))
s, d = call('GET', f'/prebatch/{pid}')
check('PS10 PASS alone is not usable: plan waits for approval', s == 200 and not d['data'].get('ready'), d['data'].get('blockers'))
for t in (clove_t, pep_t):
    s, d = call('POST', f'/prebatch/tests/{t}/approve', {})
check('PS11 approval works', s == 200, (s, d.get('message')))
s, d = call('GET', f'/prebatch/{pid}')
check('PS12 plan ready after approval', d['data'].get('ready'), d['data'].get('blockers'))
s, d = call('GET', '/prebatch?product_id=16&include=items')
it = [x for x in d['data']['items'] if x['id'] == pid]
s1 = json.dumps(it)
check('PS13 Batching plan list shows per material sample g, moisture, observations, approver', it and '20' in s1 and 'Pungent' in s1 and 'Super Admin' in s1, s1[:600])
s, d = call('POST', '/prebatch/allocations/999999/invalidate', {})
check('PS14 Invalidate lot endpoint removed', s == 404, s)

# second plan: every plan needs its own new test (no reuse of plan 1 results)
s, d = call('POST', '/prebatch', {'product_id': 16, 'recipe_id': 29, 'items': [{'material_id': 2, 'sample_qty': 10}, {'material_id': 1, 'sample_qty': 10}]})
pid2 = d['data']['id']
r2 = sql(f"SELECT t.result FROM lab_tests t JOIN prebatch_samples s ON s.lab_test_id=t.id JOIN prebatch_plan_items i ON i.id=s.item_id WHERE i.plan_id={pid2}").split('\n')
check('PS15 second plan gets fresh PENDING tests (no reuse)', r2 == ['PENDING', 'PENDING'], r2)

# ---- batch start: recipe requires Pre-Sensory -> plan needed; snapshot stored
bodyb = {'product_id': 16, 'recipe_id': 29, 'planned_qty_kg': 1, 'production_date': '2026-12-17', 'ingredients': [{'material_id': 2, 'no_of_bags': 1, 'weight_per_bag': 1, 'weighed_qty': 1}, {'material_id': 1, 'no_of_bags': 1, 'weight_per_bag': 0.5, 'weighed_qty': 0.5}]}
s, d = call('POST', '/batches', bodyb)
check('B1 batch without a plan refused when recipe needs Pre-Sensory', s == 409, (s, d.get('message')))
s, d = call('POST', '/batches', {**bodyb, 'prebatch_plan_id': pid2})
check('B2 batch with un-approved plan refused', s >= 400, (s, d.get('message')))
s, d = call('POST', '/batches', {**bodyb, 'prebatch_plan_id': pid})
check('B3 batch starts with approved plan', s in (200, 201), (s, d.get('message')))
bid = (d.get('data') or {}).get('id')
snap = json.loads(sql(f"SELECT lab_snapshot FROM batch_master WHERE id={bid}") or '{}') if bid else {}
check('B4 batch stores recipe lab-test snapshot', snap.get('PRE_SENSORY') == 1 and snap.get('POST_BATCH_MOISTURE') == 1 and snap.get('SIEVE') == 0, snap)
# change recipe config after the batch was made
s, d = call('PUT', '/recipes/29/lab-tests', {'tests': {'PRE_SENSORY': False, 'PRE_SENSORY_MOISTURE': False, 'SIEVE': True, 'MOISTURE': True}})
check('R1 recipe lab tests saved (independent checkboxes)', s == 200 and d['data']['tests']['SIEVE'] and not d['data']['tests']['PRE_SENSORY'], (s, d.get('message')))
snap2 = json.loads(sql(f"SELECT lab_snapshot FROM batch_master WHERE id={bid}"))
check('R2 existing batch snapshot NOT changed by recipe edit', snap2 == snap, snap2)
s, d = call('GET', f'/batches/{bid}')
check('R3 batch detail returns its own lab tests', [x['code'] for x in d['data'].get('lab_tests', [])] == ['PRE_SENSORY', 'PRE_SENSORY_MOISTURE', 'POST_BATCH_MOISTURE'], d['data'].get('lab_tests'))
s, d = call('PUT', '/recipes/29/lab-tests', {'tests': {'PRE_SENSORY_MOISTURE': True}})
check('R4 Pre-Sensory Moisture without Pre-Sensory refused', s >= 400, (s, d.get('message')))
s, d = call('POST', '/batches', {**bodyb, 'production_date': '2026-12-17', 'ingredients': [{'material_id': 2, 'no_of_bags': 1, 'weight_per_bag': 1, 'weighed_qty': 1}, {'material_id': 1, 'no_of_bags': 1, 'weight_per_bag': 0.5, 'weighed_qty': 0.5}]})
check('R5 new batch after untick of Pre-Sensory: direct batch allowed without plan', s in (200, 201), (s, d.get('message')))
if s in (200, 201):
    sn = json.loads(sql(f"SELECT lab_snapshot FROM batch_master WHERE id={d['data']['id']}"))
    check('R6 new batch snapshot follows the new recipe ticks', sn.get('PRE_SENSORY') == 0 and sn.get('SIEVE') == 1, sn)
# restore
call('PUT', '/recipes/29/lab-tests', {'tests': {'PRE_SENSORY': True, 'PRE_SENSORY_MOISTURE': True, 'POST_BATCH_MOISTURE': True, 'SIEVE': False, 'MOISTURE': False}})
print(f"\n{sum(o for _, o in R)}/{len(R)} passed")
json.dump(R, open('/home/claude/tools/res_ps.json', 'w'))
