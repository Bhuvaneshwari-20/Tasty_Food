import React, { useEffect, useState } from 'react';
import { View, TextInput, StyleSheet } from 'react-native';
import { Text, ActivityIndicator, Button } from 'react-native-paper';
import api, { errMsg } from '../../api';
import ModalShell from '../ModalShell';
import { ErrorBox, InfoBox, ModalFooter } from '../FormBits';
import { COLORS } from '../../theme';

const txt = (x) => (x === null || x === undefined ? '' : String(x));
const digits = (t) => t.replace(/[^0-9]/g, '');

// Free pcs rules: "buy 10 pcs, 1 pc free", one rule per pack size. A sales order fills its free pieces from here (it can still be changed there).
export default function FreePcsRulesModal({ visible, onDismiss, onSaved, canEdit }) {
  const [items, setItems] = useState(null);
  const [draft, setDraft] = useState({});     // packing_rate_id -> { buy, free }
  const [q, setQ] = useState('');
  const [all, setAll] = useState({ buy: '', free: '' });
  const [bad, setBad] = useState({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!visible) return;
    setItems(null); setQ(''); setAll({ buy: '', free: '' }); setBad({}); setErr(''); setSaving(false);
    api.get('/sales/free-rules').then((r) => {
      const l = r.data.data.items;
      setItems(l); setDraft(Object.fromEntries(l.map((x) => [x.packing_rate_id, { buy: txt(x.buy_qty), free: txt(x.free_qty) }])));
    }).catch((e) => setErr(errMsg(e)));
  }, [visible]);

  const list = (items || []).filter((x) => `${x.product_name} ${x.packing_size_label} ${x.sku_code}`.toLowerCase().includes(q.trim().toLowerCase()));
  const set = (id, k) => (t) => { setDraft((p) => ({ ...p, [id]: { ...p[id], [k]: digits(t) } })); setBad((p) => ({ ...p, [id]: false })); };
  const fillShown = () => { setDraft((p) => ({ ...p, ...Object.fromEntries(list.map((x) => [x.packing_rate_id, { ...all }])) })); setBad({}); };

  const save = async () => {
    const changed = items.filter((x) => draft[x.packing_rate_id].buy !== txt(x.buy_qty) || draft[x.packing_rate_id].free !== txt(x.free_qty));
    const wrong = Object.fromEntries(changed.filter((x) => { const d = draft[x.packing_rate_id]; return !(Number(d.buy) > 0) !== !(Number(d.free) > 0); }).map((x) => [x.packing_rate_id, true]));
    setBad(wrong);
    if (Object.keys(wrong).length) { setErr('Enter both the buy pcs and the free pcs in the red rows, or leave both blank'); return; }
    if (!changed.length) { onDismiss(); return; }
    setSaving(true); setErr('');
    try {
      await api.put('/sales/free-rules', { items: changed.map((x) => ({ packing_rate_id: x.packing_rate_id, buy_qty: draft[x.packing_rate_id].buy, free_qty: draft[x.packing_rate_id].free })) });
      setSaving(false); onSaved && onSaved(changed.length);
    } catch (e) { setErr(errMsg(e)); setSaving(false); }
  };

  const box = (value, onChange, label, red) => (
    <TextInput value={value} onChangeText={onChange} editable={!!canEdit} keyboardType="number-pad" selectTextOnFocus accessibilityLabel={label} placeholder="-" placeholderTextColor={COLORS.greyLight}
      style={[s.box, red && { borderColor: COLORS.danger, backgroundColor: COLORS.dangerBg }]} />
  );
  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="gift-outline" maxWidth={760} title="Free Pcs Rules" subtitle="Free pieces are filled by themselves in the sales order"
      footer={canEdit ? <ModalFooter onCancel={onDismiss} onSave={save} saving={saving} disabled={!items} label="Save Rules" /> : <Button onPress={onDismiss}>Close</Button>}>
      <View>
        <InfoBox tone="ok" text="Example: Buy 10, Free 1. An order of 200 pcs gets 20 pcs free. Leave blank for no free pcs." />
        <TextInput value={q} onChangeText={setQ} placeholder="Search product / pack size" placeholderTextColor={COLORS.grey} style={[s.box, s.search]} />
        {!!canEdit && !!list.length && (
          <View style={[s.row, s.fill]}>
            <Text style={s.fillT}>{q.trim() ? `Same rule for the ${list.length} shown` : 'Same rule for all products'}</Text>
            {box(all.buy, (t) => setAll((p) => ({ ...p, buy: digits(t) })), 'Buy pcs for all')}
            {box(all.free, (t) => setAll((p) => ({ ...p, free: digits(t) })), 'Free pcs for all')}
            <Button mode="outlined" onPress={fillShown} textColor={COLORS.primary} style={{ marginLeft: 8, borderRadius: 10 }}>Fill</Button>
          </View>
        )}
        <View style={[s.row, s.head]}><Text style={[s.headT, { flex: 1 }]}>Product · Pack</Text><Text style={[s.headT, s.num]}>Buy pcs</Text><Text style={[s.headT, s.num]}>Free pcs</Text></View>
        {!items && !err && <ActivityIndicator color={COLORS.primary} style={{ margin: 20 }} />}
        {list.map((x) => {
          const d = draft[x.packing_rate_id] || {};
          return (
            <View key={x.packing_rate_id} style={s.row}>
              <View style={{ flex: 1, minWidth: 0, paddingRight: 8 }}>
                <Text style={s.name} numberOfLines={1}>{`${x.product_name} · ${x.packing_size_label}`}</Text>
                <Text style={s.sub}>{`${x.sku_code}${x.pcs_per_bundle ? ` · ${x.pcs_per_bundle} pcs / bag` : ''}`}</Text>
              </View>
              {box(d.buy, set(x.packing_rate_id, 'buy'), `Buy pcs ${x.product_name} ${x.packing_size_label}`, bad[x.packing_rate_id])}
              {box(d.free, set(x.packing_rate_id, 'free'), `Free pcs ${x.product_name} ${x.packing_size_label}`, bad[x.packing_rate_id])}
            </View>
          );
        })}
        {!!items && !list.length && <Text style={[s.sub, { padding: 16, textAlign: 'center' }]}>No pack size found</Text>}
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, paddingHorizontal: 10, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  head: { backgroundColor: COLORS.ink2, borderTopLeftRadius: 10, borderTopRightRadius: 10, paddingVertical: 10 },
  headT: { color: COLORS.inkText, fontSize: 12.5, fontWeight: '700' },
  num: { width: 92, marginLeft: 8, textAlign: 'center' },
  fill: { backgroundColor: COLORS.surface2, borderRadius: 10, borderBottomWidth: 0, marginBottom: 10, flexWrap: 'wrap' },
  fillT: { flexGrow: 1, flexBasis: 150, fontSize: 13, fontWeight: '700', color: COLORS.text },
  box: { width: 92, height: 40, marginLeft: 8, borderWidth: 1, borderColor: COLORS.border, borderRadius: 9, backgroundColor: COLORS.surface, textAlign: 'center', fontSize: 15, fontWeight: '700', color: COLORS.text },
  search: { width: '100%', marginLeft: 0, marginVertical: 10, textAlign: 'left', paddingHorizontal: 12, fontWeight: '500' },
  name: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  sub: { fontSize: 12, fontWeight: '500', color: COLORS.grey, marginTop: 1 },
});
