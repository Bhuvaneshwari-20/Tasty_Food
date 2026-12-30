import React, { useEffect, useState } from 'react';
import { View, TextInput, Pressable, Platform, StyleSheet } from 'react-native';
import { Text, ActivityIndicator, Button } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../../api';
import ModalShell from '../ModalShell';
import SelectField from '../SelectField';
import FilterChips from '../FilterChips';
import useLayout from '../../hooks/useLayout';
import { useSalesLookups, ruleOn, dmy } from '../../sales';
import { ErrorBox, ModalFooter, todayStr } from '../FormBits';
import { COLORS } from '../../theme';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// small date box (web: calendar, phone: YYYY-MM-DD)
const DateBox = ({ label, value, onChange, min, red, off }) => (Platform.OS === 'web'
  ? React.createElement('input', { type: 'date', value: value || '', min: min || undefined, disabled: off, 'aria-label': label, onChange: (e) => onChange(e.target.value),
    onClick: (e) => { try { e.target.showPicker(); } catch (x) { /* older browser */ } },
    style: { width: 142, height: 38, boxSizing: 'border-box', padding: '0 8px', borderRadius: 10, border: `1px solid ${red ? COLORS.danger : COLORS.border}`, backgroundColor: red ? COLORS.dangerBg : COLORS.surface, color: COLORS.text, fontSize: 13.5, fontWeight: 600, fontFamily: 'inherit' } })
  : <TextInput value={value} onChangeText={onChange} editable={!off} placeholder="YYYY-MM-DD" placeholderTextColor={COLORS.greyLight} accessibilityLabel={label} maxLength={10} style={[s.box, { width: 122, height: 38, fontSize: 13.5 }, red && { borderColor: COLORS.danger, backgroundColor: COLORS.dangerBg }]} />);

const txt = (x) => (x === null || x === undefined ? '' : String(x));
const digits = (t) => t.replace(/[^0-9]/g, '');

// Free pcs rules: "buy 10 pcs, 1 pc free", one rule per customer + pack size. A sales order of that customer fills its free pieces from here.
// Offer from - to (per product): only orders with an ORDER DATE inside it get the free pieces. Both dates empty = always.
// A customer without a rule gets no free pieces. One card per product, one line per gram inside it.
export default function FreePcsRulesModal({ visible, onDismiss, onSaved, canEdit }) {
  const { data: lk } = useSalesLookups(visible);
  const { isPhone } = useLayout();
  const [customerId, setCustomerId] = useState(null);
  const [view, setView] = useState('all');    // all | rule (only the grams with free pcs)
  const [items, setItems] = useState(null);
  const [draft, setDraft] = useState({});     // packing_rate_id -> { buy, free, from, to }; the dates are the same for every gram of a product
  const [q, setQ] = useState('');
  const [all, setAll] = useState({ buy: '', free: '', from: '', to: '' });
  const [bad, setBad] = useState({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (visible) setCustomerId(null);
  }, [visible]);

  useEffect(() => {
    if (!visible) return undefined;
    setItems(null); setView('all'); setQ(''); setAll({ buy: '', free: '', from: '', to: '' }); setBad({}); setErr(''); setSaving(false);
    if (!customerId) return undefined;
    let live = true;   // a slow answer for another customer never replaces this one
    api.get('/sales/free-rules', { params: { customer_id: customerId } }).then((r) => {
      if (!live) return;
      const l = r.data.data.items;
      const dates = {};   // product -> the dates of its first gram with a rule (a gram filled later gets the same)
      l.forEach((x) => { if (x.buy_qty && !dates[x.product_name]) dates[x.product_name] = x; });
      setItems(l); setDraft(Object.fromEntries(l.map((x) => { const d = x.buy_qty ? x : dates[x.product_name]; return [x.packing_rate_id, { buy: txt(x.buy_qty), free: txt(x.free_qty), from: txt(d?.valid_from), to: txt(d?.valid_to) }]; })));
    }).catch((e) => { if (live) setErr(errMsg(e)); });
    return () => { live = false; };
  }, [visible, customerId]);

  const withRule = new Set((lk?.free_rules || []).map((x) => x.customer_id));
  const customerOpts = (lk?.customers || []).map((c) => ({ value: c.id, label: `${c.customer_name}${c.city ? ` · ${c.city}` : ''}${withRule.has(c.id) ? ' · has free rule' : ''}` }));
  const isChanged = (x) => { const d = draft[x.packing_rate_id]; return d.buy !== txt(x.buy_qty) || d.free !== txt(x.free_qty) || ((!!d.buy || !!d.free) && (d.from !== txt(x.valid_from) || d.to !== txt(x.valid_to))); };
  const pickCustomer = (id) => {
    if (id !== customerId && (items || []).some(isChanged)) { setErr('Save the changes of this customer first, or Cancel'); return; }
    setCustomerId(id);
  };

  const filled = (x) => !!(draft[x.packing_rate_id]?.buy || draft[x.packing_rate_id]?.free);
  const hasRule = (x) => filled(x) || !!x.buy_qty;   // a rule being cleared stays on the screen until it is saved
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const list = (items || []).filter((x) => { const t = `${x.product_name} ${x.packing_size_label} ${x.sku_code}`.toLowerCase(); return words.every((w) => t.includes(w)) && (view === 'all' || hasRule(x)); });
  const products = [...list.reduce((m, x) => m.set(x.product_name, [...(m.get(x.product_name) || []), x]), new Map())];   // [name, grams shown]
  const ruleCount = (items || []).filter(filled).length;
  const changedCount = (items || []).filter(isChanged).length;
  const set = (id, k) => (t) => { setDraft((p) => ({ ...p, [id]: { ...p[id], [k]: digits(t) } })); setBad((p) => ({ ...p, [id]: false })); };
  // offer dates belong to the product: every gram of it (also the ones not shown now) gets them
  const setDates = (names, dates) => { setDraft((p) => ({ ...p, ...Object.fromEntries(items.filter((x) => names.includes(x.product_name)).map((x) => [x.packing_rate_id, { ...p[x.packing_rate_id], ...dates }])) })); setBad({}); setErr(''); };
  const setRule = (rows, rule) => {
    if (rule.from !== undefined) setDates([...new Set(rows.map((x) => x.product_name))], { from: rule.from, to: rule.to });
    setDraft((p) => ({ ...p, ...Object.fromEntries(rows.map((x) => [x.packing_rate_id, { ...p[x.packing_rate_id], ...rule }])) })); setBad({});
  };
  const badDates = (d) => !!(d.from || d.to) && (!DATE_RE.test(d.from) || !DATE_RE.test(d.to) || d.to < d.from);
  const fillShown = () => setRule(list, all);

  const save = async () => {
    const changed = items.filter(isChanged);
    const wrong = Object.fromEntries(changed.filter((x) => { const d = draft[x.packing_rate_id]; return !(Number(d.buy) > 0) !== !(Number(d.free) > 0); }).map((x) => [x.packing_rate_id, true]));
    setBad(wrong);
    if (Object.keys(wrong).length) { setQ(''); setView('rule'); setErr('Enter both the buy pcs and the free pcs in the red rows, or leave both blank'); return; }
    const late = changed.find((x) => filled(x) && badDates(draft[x.packing_rate_id]));
    if (late) { setQ(''); setView('rule'); setErr(`${late.product_name}: enter both offer dates (To not before From), or leave both blank`); return; }
    if (!changed.length) { onDismiss(); return; }
    setSaving(true); setErr('');
    try {
      await api.put('/sales/free-rules', { customer_id: customerId, items: changed.map((x) => ({ packing_rate_id: x.packing_rate_id, buy_qty: draft[x.packing_rate_id].buy, free_qty: draft[x.packing_rate_id].free,
        valid_from: draft[x.packing_rate_id].from, valid_to: draft[x.packing_rate_id].to })) });
      setSaving(false); onSaved && onSaved(changed.length);
    } catch (e) { setErr(errMsg(e)); setSaving(false); }
  };

  const box = (value, onChange, label, red) => (
    <TextInput value={value} onChangeText={onChange} editable={!!canEdit} keyboardType="number-pad" selectTextOnFocus accessibilityLabel={label} placeholder="0" placeholderTextColor={COLORS.greyLight}
      style={[s.box, red && { borderColor: COLORS.danger, backgroundColor: COLORS.dangerBg }]} />
  );
  // "Buy [10] Free [1]"
  const pair = (d, onBuy, onFree, name, red) => (
    <View style={s.pair}>
      <Text style={s.word}>Buy</Text>{box(d.buy, onBuy, `Buy pcs ${name}`, red)}
      <Text style={[s.word, { marginLeft: 12 }]}>Free</Text>{box(d.free, onFree, `Free pcs ${name}`, red)}
    </View>
  );
  // "From [ ] To [ ]"
  const dates = (d, onChange, name) => (
    <View style={s.pair}>
      <Text style={s.word}>From</Text><DateBox label={`Offer from ${name}`} value={d.from} onChange={(t) => onChange({ from: t, to: d.to })} red={badDates(d)} off={!canEdit} />
      <Text style={[s.word, { marginLeft: 12 }]}>To</Text><DateBox label={`Offer to ${name}`} value={d.to} onChange={(t) => onChange({ from: d.from, to: t })} min={d.from} red={badDates(d)} off={!canEdit} />
    </View>
  );
  const today = todayStr();
  const offerText = (d) => { const r = { valid_from: d.from, valid_to: d.to };
    return !d.from && !d.to ? ['Always on', COLORS.green] : badDates(d) ? ['Enter both dates', COLORS.danger] : ruleOn(r, today) ? ['Offer on now', COLORS.green] : today < d.from ? [`Starts ${dmy(d.from)}`, COLORS.info] : [`Ended ${dmy(d.to)}`, COLORS.danger]; };
  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="gift-outline" maxWidth={1080} title="Free Pcs Rules" subtitle="Free pieces are filled by themselves in the sales order"
      footer={canEdit ? <ModalFooter onCancel={onDismiss} onSave={save} saving={saving} disabled={!items} label={changedCount ? `Save Rules (${changedCount})` : 'Save Rules'} /> : <Button onPress={onDismiss}>Close</Button>}>
      <View>
        <SelectField label="Customer *" value={customerId} options={customerOpts} onChange={pickCustomer} />
        {!customerId && (
          <View style={s.start}>
            <MCI name="account-search-outline" size={40} color={COLORS.primary} />
            <Text style={s.startT}>Select a customer first</Text>
            <Text style={[s.sub, { textAlign: 'center' }]}>Only that customer gets the free pcs. Example: Buy 10, Free 1 - an order of 200 pcs gets 20 pcs free.</Text>
          </View>
        )}
        {!!customerId && !items && !err && <ActivityIndicator color={COLORS.primary} style={{ margin: 30 }} />}
        {!!items && (<>
          {!!canEdit && (
            <View style={s.fill}>
              <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 220, marginVertical: 4 }}>
                <Text style={s.fillT}>Same rule for many products</Text>
                <Text style={s.sub}>{`Fills the ${list.length} gram sizes shown below`}</Text>
              </View>
              {pair(all, (t) => setAll((p) => ({ ...p, buy: digits(t) })), (t) => setAll((p) => ({ ...p, free: digits(t) })), 'for all')}
              <View style={{ marginLeft: 14 }}>{dates(all, (x) => setAll((p) => ({ ...p, ...x })), 'for all')}</View>
              <Button mode="contained" onPress={fillShown} disabled={!list.length || badDates(all) || !(Number(all.buy) > 0 && Number(all.free) > 0)} buttonColor={COLORS.primary} textColor={COLORS.surface} style={s.fillBtn}>Fill</Button>
            </View>
          )}
          <View style={s.find}>
            <MCI name="magnify" size={22} color={COLORS.grey} />
            <TextInput value={q} onChangeText={setQ} placeholder="Type a product or gram" placeholderTextColor={COLORS.grey} accessibilityLabel="Search product or gram" autoCorrect={false} style={s.findT} />
            {!!q && <Pressable onPress={() => setQ('')} accessibilityRole="button" accessibilityLabel="Clear the search" style={s.icon}><MCI name="close" size={20} color={COLORS.grey} /></Pressable>}
          </View>
          <FilterChips value={view} onChange={setView} options={[{ value: 'all', label: `All (${items.length})` }, { value: 'rule', label: `With free pcs (${ruleCount})` }]} />
          <ErrorBox text={err} />
          <View style={[s.cards, isPhone && { marginHorizontal: 0 }]}>
            {products.map(([name, rows]) => {
              const on = rows.filter(filled).length;
              const first = rows.map((x) => draft[x.packing_rate_id]).find((d) => Number(d.buy) > 0 && Number(d.free) > 0);
              return (
                <View key={name} style={[s.card, isPhone && { flexBasis: '100%', marginHorizontal: 0 }, on > 0 && s.cardOn]}>
                  <View style={s.cardHead}>
                    <MCI name="gift-outline" size={20} color={on ? COLORS.green : COLORS.greyLight} />
                    <Text style={s.name} numberOfLines={2}>{name}</Text>
                    {!!canEdit && !!first && rows.length > 1 && on < rows.length && (
                      <Pressable onPress={() => setRule(rows, first)} accessibilityRole="button" accessibilityLabel={`Same rule for all grams of ${name}`} style={({ hovered }) => [s.copy, hovered && { backgroundColor: COLORS.greenBg }]}>
                        <Text style={s.copyT}>Same for all grams</Text>
                      </Pressable>
                    )}
                  </View>
                  {on > 0 && (() => { const d = draft[rows.find(filled).packing_rate_id]; const [t, c] = offerText(d); return (
                    <View style={s.offer}>
                      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 90 }}><Text style={s.offerT}>Offer dates</Text><Text style={[s.sub, { color: c, fontWeight: '700' }]}>{t}</Text></View>
                      {dates(d, (x) => setDates([name], x), name)}
                    </View>
                  ); })()}
                  {rows.map((x) => {
                    const id = x.packing_rate_id; const d = draft[id] || {}; const label = `${x.product_name} ${x.packing_size_label}`;
                    const ok = Number(d.buy) > 0 && Number(d.free) > 0;
                    const sample = Number(d.buy) * 10;
                    return (
                      <View key={id} style={[s.gram, filled(x) && s.gramOn]}>
                        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 100, marginVertical: 4 }}>
                          <Text style={s.gramT}>{x.packing_size_label}</Text>
                          <Text style={[s.sub, ok && { color: COLORS.green, fontWeight: '700' }]}>{ok ? `${sample.toLocaleString('en-IN')} pcs \u2192 ${(Number(d.free) * 10).toLocaleString('en-IN')} free` : x.buy_qty && !filled(x) ? 'Removed when saved' : 'No free pcs'}</Text>
                        </View>
                        {pair(d, set(id, 'buy'), set(id, 'free'), label, bad[id])}
                        {!!canEdit && (filled(x)
                          ? <Pressable onPress={() => setRule([x], { buy: '', free: '' })} accessibilityRole="button" accessibilityLabel={`Remove the rule of ${label}`} style={({ hovered }) => [s.icon, hovered && { backgroundColor: COLORS.dangerBg }]}><MCI name="close" size={18} color={COLORS.danger} /></Pressable>
                          : <View style={s.icon} />)}
                      </View>
                    );
                  })}
                </View>
              );
            })}
          </View>
          {!list.length && <Text style={[s.sub, { padding: 24, textAlign: 'center' }]}>{view === 'rule' && !words.length ? 'This customer has no free pcs yet' : 'No product found'}</Text>}
        </>)}
        {!items && <ErrorBox text={err} />}
      </View>
    </ModalShell>
  );
}

const s = StyleSheet.create({
  start: { alignItems: 'center', paddingVertical: 36, paddingHorizontal: 20 },
  startT: { fontSize: 17, fontWeight: '800', color: COLORS.text, marginTop: 10, marginBottom: 4 },
  // same rule for many
  fill: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', backgroundColor: COLORS.surface2, borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 8, marginBottom: 12 },
  fillT: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  fillBtn: { borderRadius: 10, marginLeft: 12, marginVertical: 4 },
  // search
  find: { flexDirection: 'row', alignItems: 'center', height: 50, borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, paddingLeft: 14, paddingRight: 6, backgroundColor: COLORS.surface, marginBottom: 8 },
  findT: { flex: 1, minWidth: 0, height: '100%', marginLeft: 10, fontSize: 15.5, fontWeight: '600', color: COLORS.text, outlineStyle: 'none' },
  // product cards
  cards: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', marginHorizontal: -6, marginTop: 4 },
  card: { flexGrow: 1, flexBasis: 430, margin: 6, borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, backgroundColor: COLORS.surface, overflow: 'hidden' },
  cardOn: { borderColor: COLORS.green },
  cardHead: { flexDirection: 'row', alignItems: 'center', minHeight: 50, paddingHorizontal: 14, paddingVertical: 6, backgroundColor: COLORS.surface2 },
  name: { flex: 1, marginLeft: 10, fontSize: 15.5, fontWeight: '800', color: COLORS.text },
  copy: { borderWidth: 1, borderColor: COLORS.green, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, marginLeft: 8 },
  copyT: { fontSize: 12, fontWeight: '700', color: COLORS.green },
  offer: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 6, borderTopWidth: 1, borderTopColor: COLORS.line },
  offerT: { fontSize: 13, fontWeight: '800', color: COLORS.textSoft },
  gram: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', alignContent: 'center', minHeight: 62, paddingLeft: 14, paddingRight: 6, borderTopWidth: 1, borderTopColor: COLORS.line },
  gramOn: { backgroundColor: COLORS.greenBg },
  gramT: { fontSize: 15.5, fontWeight: '800', color: COLORS.text },
  sub: { fontSize: 12.5, fontWeight: '600', color: COLORS.grey, marginTop: 1 },
  pair: { flexDirection: 'row', alignItems: 'center', marginVertical: 4 },
  word: { fontSize: 13, fontWeight: '700', color: COLORS.textSoft, marginRight: 7 },
  box: { width: 64, height: 42, borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, backgroundColor: COLORS.surface, textAlign: 'center', fontSize: 16, fontWeight: '800', color: COLORS.text },
  icon: { width: 34, height: 34, borderRadius: 9, marginLeft: 4, alignItems: 'center', justifyContent: 'center' },
});