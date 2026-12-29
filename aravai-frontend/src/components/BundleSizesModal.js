import React, { useCallback, useEffect, useState } from 'react';
import { View, TextInput, Pressable } from 'react-native';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import FilterChips from './FilterChips';
import { Text, Button, ActivityIndicator } from 'react-native-paper';
import api, { errMsg } from '../api';
import ModalShell from './ModalShell';
import { COLORS, fmt } from '../theme';
import { todayStr } from '../productionUtils';
import { ExcelButtons, DateInput } from './BundleExcel';

const FIELDS = [['hsn_code', 'HSN'], ['pcs_per_bundle', 'Packets'], ['bag_kg', 'Kg'], ['from_date', 'From'], ['to_date', 'To']];
const asText = (v) => (v == null ? '' : String(v));
const toDMY = (s) => (s ? String(s).split('-').reverse().join('-') : '');
const toISO = (s) => {   // DD-MM-YYYY -> YYYY-MM-DD, '' if not a real date
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(String(s || '').trim());
  if (!m) return '';
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : '';
};

// "Bundle sizes": packets per bag and bag in kg, set for every pack size (SKU).
// e.g. Sambar 50GM = 400 pcs, 20 kg (from the finished goods sheet). Leave blank = not bundled yet.
export default function BundleSizesModal({ visible, onDismiss, canEdit }) {
  const [items, setItems] = useState([]);
  const [draft, setDraft] = useState({});     // "rateId:field" -> text being typed
  const [rowErr, setRowErr] = useState({});   // "rateId:field" -> error
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [logOpen, setLogOpen] = useState({});   // product id -> show all edits
  const [missing, setMissing] = useState(false);
  const [open, setOpen] = useState({});       // product name -> expanded
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState('sizes');   // 'sizes', 'history' or 'log'
  const [newRows, setNewRows] = useState([]);   // Excel rows to add or update

  const load = useCallback(async () => {
    setLoading(true); setErr('');
    try {
      const r = await api.get('/bundling/bundle-sizes');
      const rows = (r.data.data.items || []).map((x) => ({ ...x, from_date: toDMY(x.from_date), to_date: toDMY(x.to_date) }));
      setItems(rows);
      setDraft(Object.fromEntries(rows.flatMap((x) => FIELDS.map(([f]) => [`${x.id}:${f}`, asText(x[f])]))));
    } catch (e) { setErr(errMsg(e)); }
    setLoading(false);
  }, []);

  useEffect(() => { if (visible) { setQ(''); setMissing(false); setOpen({}); setRowErr({}); setTab('sizes'); setNewRows([]); load(); } }, [visible, load]);

  const changedFields = (it) => FIELDS.map(([f]) => f).filter((f) => String(draft[`${it.id}:${f}`] ?? '').trim() !== asText(it[f]));

  const saveAll = async () => {
    // 1) check only the boxes you changed
    const errs = {};

    items.forEach((it) => {
      if (!changedFields(it).length) return;
      const from = String(draft[`${it.id}:from_date`] || '').trim();
      const to = String(draft[`${it.id}:to_date`] || '').trim();
      if (from && !toISO(from)) errs[`${it.id}:from_date`] = 'From date: use DD-MM-YYYY';
      if (to && !toISO(to)) errs[`${it.id}:to_date`] = 'To date: use DD-MM-YYYY';
      const pcs = Number(draft[`${it.id}:pcs_per_bundle`]);
      const kg = Number(draft[`${it.id}:bag_kg`]);
      if (!pcs || !kg) return;
      const w = Math.round(pcs * it.weight_grams) / 1000;
      if (Math.abs(kg - w) >= 0.001) errs[`${it.id}:bag_kg`] = `Bag kg must be ${w} (${fmt(pcs)} × ${it.weight_grams} g)`;
    });

    setRowErr(errs);
    if (Object.keys(errs).length) return;   // stay open, nothing saved

    // 2) Excel rows: new ones are added, existing ones are updated
    setSaving(true); setErr('');
    if (newRows.length) {
      try { await api.post('/bundling/bundle-sizes/new', { rows: newRows }); setNewRows([]); }
      catch (e) { setSaving(false); setErr(errMsg(e)); return; }
    }

    // 3) boxes typed on screen: save row by row
    const serverErrs = {};
    for (const it of items) {
      const fs = changedFields(it);
      if (!fs.length) continue;
      // a changed From date needs the packets and kg of that row too
      if (fs.includes('from_date')) {
        ['pcs_per_bundle', 'bag_kg'].forEach((f) => {
          if (!fs.includes(f) && String(draft[`${it.id}:${f}`] ?? '').trim()) fs.push(f);
        });
      }
      const body = {};
      fs.forEach((f) => { const t = String(draft[`${it.id}:${f}`] ?? '').trim(); body[f] = f.endsWith('_date') ? toISO(t) : t; });
      try {
        await api.put(`/bundling/bundle-sizes/${it.id}`, body);
      } catch (e) { serverErrs[`${it.id}:${fs[0]}`] = errMsg(e); }
    }
    setSaving(false);
    if (Object.keys(serverErrs).length) { setRowErr(serverErrs); return; }   // stay open, show the errors
    onDismiss();
  };

  const unfilled = (x) => !x.pcs_per_bundle || !x.bag_kg;
  const shown = items.filter((x) => (!missing || unfilled(x)) && (!q.trim()
    || `${x.product_name} ${x.sku_code} ${x.packing_size_label}`.toLowerCase().includes(q.trim().toLowerCase())))
    .sort((a, b) => a.product_name.localeCompare(b.product_name) || a.weight_grams - b.weight_grams);
  const changed = items.filter((it) => changedFields(it).length).length + newRows.length;

  // live line under each size: what the typed packets weigh, and whether "Bag kg" matches
  const note = (it) => {
    const end = toISO(draft[`${it.id}:to_date`]);
    if (end && end < todayStr()) return { text: `Stopped after ${toDMY(end)}`, color: COLORS.danger };
    const pcs = Number(draft[`${it.id}:pcs_per_bundle`]);
    const kg = Number(draft[`${it.id}:bag_kg`]);
    if (!pcs) return { text: 'Enter packets per bag', color: COLORS.grey };
    const w = Math.round(pcs * it.weight_grams) / 1000;
    const ok = !kg || Math.abs(kg - w) < 0.001;
    return { text: `${fmt(pcs)} × ${it.weight_grams} g = ${w} kg${ok ? '' : ` · Bag kg says ${kg}`}`, color: ok ? COLORS.grey : COLORS.warn };
  };

  // typing packets fills "Bag kg" while it is empty or still the old automatic value
  const type = (it, field, text) => setDraft((p) => {
    const next = { ...p, [`${it.id}:${field}`]: text };
    if (field === 'pcs_per_bundle') {
      const auto = (v) => (Number(v) ? String(Math.round(Number(v) * it.weight_grams) / 1000) : '');
      const kg = p[`${it.id}:bag_kg`] || '';
      if (!kg || kg === auto(p[`${it.id}:pcs_per_bundle`])) next[`${it.id}:bag_kg`] = auto(text);
    }
    return next;
  });

  const groups = [...new Set(shown.map((x) => x.product_name))].map((name) => ({ name, rows: shown.filter((x) => x.product_name === name) }));
  // searching or "Not filled" shows everything that matched; so does a short list
  const forced = !!q.trim() || missing || groups.length <= 3;
  const input = { height: 40, borderRadius: 10, borderWidth: 1, backgroundColor: '#fff', textAlign: 'center', fontSize: 15, fontWeight: '700', color: COLORS.text, width: '100%' };
  const col = { flex: 1, marginLeft: 8, minWidth: 0 };
  const head = { fontSize: 11.5, fontWeight: '700', color: COLORS.grey, textAlign: 'center' };

  const row = (it) => (
    <View key={it.id} style={{ paddingHorizontal: 12, paddingVertical: 8, borderTopWidth: 1, borderTopColor: COLORS.line }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text style={{ width: 64, fontWeight: '800', color: COLORS.text }}>{it.packing_size_label}</Text>
        {FIELDS.map(([field, hint]) => {
          const k = `${it.id}:${field}`;
          const isKg = field === 'bag_kg';
          const isDate = field.endsWith('_date');
          const edited = String(draft[k] ?? '').trim() !== asText(it[field]);
          return (
            <View key={field} style={col}>
              {isDate ? (
                <DateInput value={draft[k] ?? ''} disabled={!canEdit || saving}
                  label={`${it.product_name} ${it.packing_size_label} ${hint}`}
                  onChange={(t) => type(it, field, t)}
                  style={{ borderColor: rowErr[k] ? COLORS.danger : edited ? COLORS.primary : COLORS.border, color: COLORS.text }} />
              ) : (
                <TextInput value={draft[k] ?? ''} editable={!!canEdit && !saving} keyboardType={isKg ? 'decimal-pad' : 'number-pad'} maxLength={8}
                  onChangeText={(t) => type(it, field, t.replace(isKg ? /[^0-9.]/g : /[^0-9]/g, ''))}
                  accessibilityLabel={`${it.product_name} ${it.packing_size_label} ${hint}`} placeholder="–" placeholderTextColor={COLORS.greyLight}
                  style={[input, { borderColor: rowErr[k] ? COLORS.danger : edited ? COLORS.primary : COLORS.border }]} />
              )}
            </View>
          );
        })}
      </View>
      <Text style={{ fontSize: 12, fontWeight: '600', color: note(it).color, marginTop: 4, marginLeft: 72 }}>{note(it).text}</Text>

      {FIELDS.map(([f]) => !!rowErr[`${it.id}:${f}`] && (
        <Text key={f} style={{ color: COLORS.danger, fontSize: 12, fontWeight: '600', marginTop: 4 }}>{rowErr[`${it.id}:${f}`]}</Text>
      ))}
    </View>
  );

  const history = items
    .filter((x) => !q.trim() || `${x.product_name} ${x.sku_code} ${x.packing_size_label}`.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => a.product_name.localeCompare(b.product_name) || a.weight_grams - b.weight_grams)
    .flatMap((it) => [...(it.history || [])].reverse().map((p) => ({ ...p, it })));   // newest first
  const sizes = [];   // history grouped by pack size, newest period first
  history.forEach((p) => {
    let g = sizes.find((x) => x.it.id === p.it.id);
    if (!g) { g = { it: p.it, rows: [] }; sizes.push(g); }
    g.rows.push(p);
  });
  const TAGS = {
    Now: [COLORS.ok, COLORS.okBg],
    Upcoming: [COLORS.warn, COLORS.warnBg],
    Ended: [COLORS.grey, COLORS.greyBg],
  };
  const historyView = (
    <View>
      {sizes.map(({ it, rows }) => (
        <View key={it.id} style={{ borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, marginBottom: 10, overflow: 'hidden', backgroundColor: '#fff' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', padding: 10, backgroundColor: COLORS.surface2 }}>
            <MCI name="cube-outline" size={18} color={COLORS.primary} />
            <Text style={{ flex: 1, marginLeft: 8, fontWeight: '800', fontSize: 14, color: COLORS.text }}>{`${it.product_name} · ${it.packing_size_label}`}</Text>
          </View>
          {rows.map((p) => {
            const t = todayStr();
            const tag = p.from_date > t ? 'Upcoming' : p.to_date && p.to_date < t ? 'Ended' : 'Now';
            const [color, bg] = TAGS[tag];
            return (
              <View key={p.from_date} style={{ flexDirection: 'row', alignItems: 'center', padding: 10, borderTopWidth: 1, borderTopColor: COLORS.line, borderLeftWidth: 4, borderLeftColor: color }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: COLORS.text }}>
                    {`${p.pcs_per_bundle || '-'} packets / bag  ·  ${p.bag_kg ? Number(p.bag_kg) : '-'} kg`}
                  </Text>
                  <Text style={{ fontSize: 12, fontWeight: '600', color: COLORS.grey, marginTop: 2 }}>
                    {`${toDMY(p.from_date)}  →  ${p.to_date ? toDMY(p.to_date) : 'running'}`}
                  </Text>
                </View>
                <View style={{ backgroundColor: bg, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 }}>
                  <Text style={{ fontSize: 12, fontWeight: '800', color }}>{tag}</Text>
                </View>
              </View>
            );
          })}
        </View>
      ))}
      {!sizes.length && <Text style={{ padding: 12, color: COLORS.grey }}>No history found</Text>}
    </View>
  );

  const LABEL = { hsn_code: 'HSN', pcs_per_bundle: 'Packets / bag', bag_kg: 'Bag kg', sack_weight_g: 'Empty bag (g)', from_date: 'From', to_date: 'To' };
  const val = (f, x) => (x == null ? '-' : f.endsWith('_date') ? toDMY(x) : x);
  const logs = items
    .filter((x) => !q.trim() || `${x.product_name} ${x.sku_code} ${x.packing_size_label}`.toLowerCase().includes(q.trim().toLowerCase()))
    .flatMap((it) => (it.log || []).map((l) => ({ ...l, it })))
    .sort((a, b) => b.id - a.id);   // latest edit first
  // group the edits by pack size, then by save (same user + same minute = one entry)
  const logGroups = [];
  logs.forEach((l) => {
    let g = logGroups.find((x) => x.it.id === l.it.id);
    if (!g) { g = { it: l.it, entries: [], count: 0 }; logGroups.push(g); }
    g.count += 1;
    const k = `${l.edited_by}|${l.edited_at}`;
    let e = g.entries.find((x) => x.k === k);
    if (!e) { e = { k, by: l.edited_by, at: l.edited_at, rows: [] }; g.entries.push(e); }
    e.rows.push(l);
  });
  const SHOW = 3;   // latest saves shown before "Show all"
  const logView = (
    <View>
      {logGroups.map((g) => {
        const all = !!logOpen[g.it.id];
        const entries = all ? g.entries : g.entries.slice(0, SHOW);
        return (
          <View key={g.it.id} style={{ borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, marginBottom: 10, overflow: 'hidden', backgroundColor: '#fff' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', padding: 10, backgroundColor: COLORS.surface2 }}>
              <MCI name="cube-outline" size={18} color={COLORS.primary} />
              <Text style={{ flex: 1, marginLeft: 8, fontWeight: '800', fontSize: 14, color: COLORS.text }}>{`${g.it.product_name} · ${g.it.packing_size_label}`}</Text>
              <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.grey }}>{`${g.count} change${g.count === 1 ? '' : 's'}`}</Text>
            </View>

            {entries.map((e, i) => {
              const latest = i === 0;
              return (
                <View key={e.k} style={{ flexDirection: 'row', alignItems: 'center', padding: 10, borderTopWidth: 1, borderTopColor: COLORS.line, borderLeftWidth: 4, borderLeftColor: latest ? COLORS.ok : COLORS.grey }}>
                  <View style={{ flex: 1 }}>
                    {e.rows.map((l) => (
                      <Text key={l.id} style={{ fontSize: 14, fontWeight: '800', color: COLORS.text, paddingVertical: 1 }}>
                        {`${LABEL[l.field] || l.field}:  `}
                        <Text style={{ color: COLORS.danger }}>{String(val(l.field, l.old_value))}</Text>
                        {'  →  '}
                        <Text style={{ color: COLORS.ok }}>{String(val(l.field, l.new_value))}</Text>
                      </Text>
                    ))}
                    <Text style={{ fontSize: 12, fontWeight: '600', color: COLORS.grey, marginTop: 2 }}>{`${e.by || '-'}  ·  ${e.at}`}</Text>
                  </View>
                  <View style={{ backgroundColor: latest ? COLORS.okBg : COLORS.greyBg, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 }}>
                    <Text style={{ fontSize: 12, fontWeight: '800', color: latest ? COLORS.ok : COLORS.grey }}>{latest ? 'Latest' : 'Earlier'}</Text>
                  </View>
                </View>
              );
            })}

            {g.entries.length > SHOW && (
              <Pressable onPress={() => setLogOpen((p) => ({ ...p, [g.it.id]: !all }))} accessibilityRole="button"
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 8, borderTopWidth: 1, borderTopColor: COLORS.line }}>
                <Text style={{ color: COLORS.primary, fontWeight: '700', fontSize: 12.5 }}>{all ? 'Show less' : `Show all ${g.entries.length} edits`}</Text>
                <MCI name={all ? 'chevron-up' : 'chevron-down'} size={18} color={COLORS.primary} />
              </Pressable>
            )}
          </View>
        );
      })}
      {!logs.length && <Text style={{ padding: 12, color: COLORS.grey }}>No edits yet</Text>}
    </View>
  );

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="format-list-numbered" maxWidth={900}
      title="Bundle Sizes" subtitle="How many packets go in one bag"
      footer={(
        <View style={{ flexDirection: 'row' }}>
          <Button mode="outlined" onPress={onDismiss} disabled={saving} textColor={COLORS.textSoft} style={{ borderRadius: 10, borderColor: COLORS.border, marginRight: 8 }}>
            {canEdit ? 'Cancel' : 'Close'}
          </Button>
          {!!canEdit && (
            <Button mode="contained" onPress={saveAll} loading={saving} disabled={saving || !changed} buttonColor={COLORS.primary} textColor={changed ? '#fff' : undefined} style={{ borderRadius: 10 }}>
              {changed ? `Save ${changed} change${changed === 1 ? '' : 's'}` : 'Save'}
            </Button>
          )}
        </View>
      )}>
      <View>
        <FilterChips value={tab} onChange={setTab} style={{ marginBottom: 10 }}
          options={[{ value: 'sizes', label: 'Bundle sizes' }, { value: 'history', label: 'History' }, { value: 'log', label: 'All edits' }]} />
        <TextInput value={q} onChangeText={setQ} placeholder="Search product or pack size" placeholderTextColor={COLORS.grey}
          style={{ height: 44, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface, paddingHorizontal: 12, fontSize: 15, color: COLORS.text, marginBottom: 10 }} />
        {tab === 'sizes' && (
          <FilterChips value={missing ? 'missing' : ''} onChange={(v) => setMissing(v === 'missing')} style={{ marginBottom: 10 }}
            options={[{ value: '', label: 'All sizes', count: items.length }, { value: 'missing', label: 'Not filled', count: items.filter(unfilled).length }]} />
        )}

        {tab === 'sizes' && !loading && (
          <ExcelButtons items={items} canEdit={canEdit} onApply={(u, n) => { setDraft((p) => ({ ...p, ...u })); setNewRows(n || []); }} />
        )}
        {!!err && <Text style={{ color: COLORS.danger, fontWeight: '600', marginBottom: 8 }}>{err}</Text>}
        {loading && <View style={{ padding: 40 }}><ActivityIndicator color={COLORS.primary} /></View>}
        {tab === 'sizes' && !loading && newRows.length > 0 && (
          <View style={{ borderWidth: 1, borderColor: COLORS.primary, borderRadius: 12, padding: 12, marginBottom: 8, backgroundColor: COLORS.primarySoft }}>
            <Text style={{ fontWeight: '800', color: COLORS.text, marginBottom: 6 }}>{`${newRows.length} row${newRows.length === 1 ? '' : 's'} to add / update`}</Text>
            {newRows.map((r, i) => (
              <Text key={i} style={{ fontSize: 12.5, fontWeight: '600', color: COLORS.textSoft, marginTop: 2 }}>
                {`${r.product_name} · ${r.size}${r.pcs_per_bundle ? ` · ${r.pcs_per_bundle} pcs/bag` : ''}${r.from_date ? ` · from ${toDMY(r.from_date)}` : ''}`}
              </Text>
            ))}
          </View>
        )}
        {tab === 'sizes' && !loading && !groups.length && <Text style={{ color: COLORS.grey, fontWeight: '600', padding: 12 }}>{missing && !q.trim() ? 'Every size is filled' : 'No pack sizes found'}</Text>}
        {tab === 'sizes' && !loading && groups.map((g) => {
          const dirty = g.rows.some((it) => changedFields(it).length || FIELDS.some(([f]) => rowErr[`${it.id}:${f}`]));
          const isOpen = forced || !!open[g.name] || dirty;
          const left = g.rows.filter(unfilled).length;
          return (
            <View key={g.name} style={{ borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, marginBottom: 8, overflow: 'hidden' }}>
              <Pressable onPress={() => setOpen((p) => ({ ...p, [g.name]: !p[g.name] }))} disabled={forced} accessibilityRole="button" accessibilityState={{ expanded: isOpen }}
                style={{ flexDirection: 'row', alignItems: 'center', padding: 12, backgroundColor: COLORS.surface2 }}>
                <Text style={{ flex: 1, fontWeight: '800', fontSize: 14, color: COLORS.text }}>{g.name}</Text>
                <Text style={{ fontSize: 12, fontWeight: '700', color: left ? COLORS.warn : COLORS.ok, marginRight: 8 }}>
                  {left ? `${left} of ${g.rows.length} not filled` : `${g.rows.length} size${g.rows.length === 1 ? '' : 's'} filled`}
                </Text>
                {!forced && <MCI name={isOpen ? 'chevron-up' : 'chevron-down'} size={20} color={COLORS.grey} />}
              </Pressable>
              {isOpen && (
                <View>
                  <View style={{ flexDirection: 'row', paddingHorizontal: 12, paddingVertical: 6 }}>
                    <Text style={[head, { width: 64, textAlign: 'left' }]}>Size</Text>
                    {['HSN code', 'Packets / bag', 'Bag kg', 'From', 'To'].map((t) => <View key={t} style={col}><Text style={head}>{t}</Text></View>)}
                  </View>
                  {g.rows.map(row)}
                </View>
              )}
            </View>
          );
        })}
        {tab === 'history' && !loading && historyView}
        {tab === 'log' && !loading && logView}
        {!canEdit && <Text style={{ color: COLORS.grey, fontSize: 12, fontWeight: '600', marginTop: 8 }}>You can view these sizes but not change them.</Text>}
      </View>
    </ModalShell>
  );
}