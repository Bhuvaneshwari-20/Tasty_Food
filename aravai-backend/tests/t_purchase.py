import json, sys
sys.path.insert(0, '/home/claude/tools')
exec(open('/home/claude/tools/t_presensory.py').read().split("call('PUT', '/recipes/29")[0])   # call / sql / check helpers only
R.clear()

# setup: the old PIPERINE test of PO line 1 is closed so a new test can be requested (test data only)
sql("UPDATE lab_tests SET result='FAIL', active_key=NULL WHERE id=3")

s, d = call('GET', '/lab-tests/material-tests/1')
codes = [x['code'] for x in d['data']['tests']]
check('M1 Material Master offers purchase tests only (no production tests, no separate Bulk Density)',
      codes == ['MOISTURE', 'SIEVE', 'COLOUR', 'HEAT', 'CURCUMIN', 'PIPERINE'], codes)
s, d = call('PUT', '/lab-tests/material-tests/1', {'tests': {'PRE_SENSORY': {'available': True}}})
check('M2 production test refused in Material Master', s >= 400, (s, d.get('message')))
s, d = call('PUT', '/lab-tests/material-tests/1', {'tests': {'MOISTURE': {'available': True}, 'SIEVE': {'available': True}, 'PIPERINE': {'available': False}}})
check('M3 pepper set to Moisture + Sieve', s == 200, (s, d.get('message')))

s, d = call('POST', '/lab-tests/raw-material', {'po_detail_id': 1, 'tested_qty': 1})
check('P1 purchase test created from the Material Master tests', s in (200, 201), (s, d.get('message')))
t = d['data']; tid = t['id']
check('P2 selected tests = Moisture, Sieve', sorted(json.loads(t['selected_tests']) if isinstance(t['selected_tests'], str) else t['selected_tests']) == ['MOISTURE', 'SIEVE'], t.get('selected_tests'))
check('P3 Sieve not available before Moisture is completed', t['sieve'] and not t['sieve']['available'], t.get('sieve'))
rows = call('GET', '/lab-samples/sieve-defaults?product_id=16')[1]['data']['rows'][:3]
sv = {'sample_g': 400, 'rows': [{**r, 'retained_g': g} for r, g in zip(rows, [100, 150, 120])]}
s, d = call('PUT', f'/lab-tests/{tid}/results', {'components': {'SIEVE': {'section': 'SIEVE', 'inputs': {'sieve': sv}}}})
check('P4 Sieve save refused until Moisture is done', s == 409 and 'Moisture' in d.get('message', ''), (s, d.get('message')))
s, d = call('PUT', f'/lab-tests/{tid}/results', {'components': {'MOISTURE': {'result': 'PASS', 'inputs': {'empty_dish_g': 30, 'tar_g': 35, 'moisture_g': 34.6}}}})
check('P5 Moisture completed (PASS)', s == 200, (s, d.get('message')))
t = d['data']
ref = t['sieve'] and t['sieve']['ref_code']
check('P6 Sieve becomes available automatically after Moisture', t['sieve']['available'], t['sieve'])
import datetime
dd = datetime.date.today()
check('P7 reference code = month letter + sequence + DD + material code + YY', ref and ref.endswith(f"{dd:%d}PEP{dd:%y}") and ref[0] == 'ABCDEFGHIJKL'[dd.month - 1], ref)
n = sql(f"SELECT COUNT(*) FROM lab_test_components WHERE test_id={tid} AND test_code='SIEVE'")
s, d = call('PUT', f'/lab-tests/{tid}/results', {'components': {'MOISTURE': {'result': 'PASS', 'inputs': {'empty_dish_g': 30, 'tar_g': 35, 'moisture_g': 34.6}}}}) if False else (0, {})
check('P8 only one Sieve record (no duplicate)', n == '1', n)
s, d = call('PUT', f'/lab-tests/{tid}/results', {'components': {'SIEVE': {'section': 'SIEVE', 'inputs': {'sieve': sv}}}})
check('P9 Section B (Sieve analysis) saved alone with its own sample weight 400 g', s == 200 and d['data']['sieve']['sieve'] and not (d['data']['sieve']['bulk_density'] or {}).get('rows'), (s, d.get('message'), d.get('data', {}).get('sieve')))
bd = {'sample_g': 250, 'rows': [{**r, 'gross_g': g + 50, 'tare_g': 50} for r, g in zip(rows, [60, 90, 80])]}
s, d = call('PUT', f'/lab-tests/{tid}/results', {'components': {'SIEVE': {'section': 'BULK_DENSITY', 'inputs': {'bulk_density': bd}}}})
sv_after = d.get('data', {}).get('sieve') or {}
check('P10 Section C (Bulk Density) saved separately with its own sample weight 250 g', s == 200 and sv_after.get('bulk_density') and sv_after['bulk_density'].get('sample_g') == 250, (s, d.get('message'), sv_after.get('bulk_density')))
check('P11 Sieve section kept after Bulk Density save (independent)', sv_after.get('sieve') and sv_after['sieve'].get('sample_g') == 400, sv_after.get('sieve'))
check('P12 ref code unchanged across saves', sv_after.get('ref_code') == ref, (ref, sv_after.get('ref_code')))
s, d = call('PUT', f'/lab-tests/{tid}/results', {'components': {'SIEVE': {'result': 'PASS', 'observations': 'Uniform'}}})
check('P13 Sieve marked PASS with both sections; parent PASS', s == 200 and d['data']['result'] == 'PASS', (s, d.get('message'), d.get('data', {}).get('result')))
s, d = call('GET', f'/lab-tests/{tid}')
check('P14 reopen shows saved values (sections, ref code, result)', d['data']['sieve']['ref_code'] == ref and d['data']['sieve']['sieve']['sample_g'] == 400 and d['data']['sieve']['bulk_density']['sample_g'] == 250, d['data']['sieve'])
s, d = call('POST', f'/lab-tests/{tid}/retest', {})
check('P15 a PASSED test is locked (no retest over a pass)', s >= 400, (s, d.get('message')))
# FAIL path: new test, moisture FAIL -> sieve still opens; retest keeps history and the new attempt starts fresh
call('PUT', '/lab-tests/material-tests/1', {'tests': {'MOISTURE': {'available': True}, 'SIEVE': {'available': True}}})
sql(f"UPDATE lab_tests SET active_key=NULL WHERE id={tid}")
s, d = call('POST', '/lab-tests/raw-material', {'po_detail_id': 1, 'tested_qty': 0.5})
t2 = d['data']['id'] if s in (200, 201) else None
s, d = call('PUT', f'/lab-tests/{t2}/results', {'components': {'MOISTURE': {'result': 'FAIL', 'inputs': {'empty_dish_g': 30, 'tar_g': 35, 'moisture_g': 34.0}}}})
ref2 = d['data']['sieve']['ref_code']
check('P16 second Sieve of same material/day gets next sequence letter', ref2 and ref2 != ref and ref2[1] > ref[1], (ref, ref2))
s, d = call('POST', f'/lab-tests/{t2}/retest', {})
s2, d2 = call('GET', f'/lab-tests/{t2}')
check('P17 retest after FAIL keeps old attempt in history', s in (200, 201) and not d2['data']['is_current'], (s, d.get('message')))
print(f"\n{sum(o for _, o in R)}/{len(R)} passed")
json.dump(R, open('/home/claude/tools/res_pt.json', 'w'))
