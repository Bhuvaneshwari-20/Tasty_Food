// Production > Moisture Test, batch by batch: one card per batch with all its raw materials. Samples of every material are collected together,
// then each material is opened for its test. onOpen(batch, material) opens the test page (SamplePanel).
import React, { useCallback, useEffect, useState } from 'react';
import { View, ScrollView, Pressable, TextInput, StyleSheet } from 'react-native';
import { Text, ActivityIndicator, Button } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../../api';
import { useUi } from '../../ui';
import useLayout from '../../hooks/useLayout';
import useDebounce from '../../hooks/useDebounce';
import FilterChips from '../FilterChips';
import Badge from '../Badge';
import EmptyView from '../EmptyView';
import { ErrorBox } from '../FormBits';
import { COLORS, fmt } from '../../theme';

export const MATERIAL_STATE = {
  NOT_COLLECTED: ['Sample not taken', 'grey'], TO_TEST: ['To test', 'warn'], NOT_SENT: ['Pass, not sent for approval', 'warn'], HOLD: ['On hold', 'warn'],
  WAITING_APPROVAL: ['Waiting for approval', 'info'], APPROVED: ['Approved', 'ok'], FAILED: ['Failed, retest', 'danger'], REJECTED: ['Rejected, retest', 'danger'],
};
const ACTION = { TO_TEST: 'Enter test', NOT_SENT: 'Open', HOLD: 'Open', WAITING_APPROVAL: 'Open', APPROVED: 'View', FAILED: 'Retest', REJECTED: 'Retest' };
const DEFAULT_G = '11';
const decimal = (x) => { const t = x.replace(/[^0-9.]/g, ''); const i = t.indexOf('.'); return i < 0 ? t : t.slice(0, i + 1) + t.slice(i + 1).replace(/\./g, ''); };
const dmy = (x) => String(x || '').split('-').reverse().join('-');
const W = { kg: 110, g: 120, pct: 100, st: 210, act: 120 };

export default function MoistureBatches({ canEnter, onOpen, turn }) {   // turn: +1 = load again (a test was saved)
  const { toast } = useUi();
  const { pad, contentWidth, width, isWide } = useLayout();
  const wide = (isWide ? contentWidth : width) >= 860;
  const [view, setView] = useState('open');
  const [search, setSearch] = useState('');
  const q = useDebounce(search, 400);
  const [data, setData] = useState(null);
  const [page, setPage] = useState(1);
  const [grams, setGrams] = useState({});    // batching_detail_id -> grams typed (nothing typed = 11 g, '' = not collected now)
  const [folded, setFolded] = useState({});  // batch_id -> true / false, else the first batch is open
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState('');
  const [rowErr, setRowErr] = useState({});

  const load = useCallback(async () => {
    try {
      const r = (await api.get('/lab-samples/moisture-batches', { params: { view, search: q || undefined, page: 1, limit: page * 20 } })).data.data;
      setData(r); setErr('');
    } catch (e) { setErr(errMsg(e)); setData((p) => p || { items: [], summary: {} }); }
  }, [view, q, page]);
  useEffect(() => { load(); }, [load, turn]);

  const gramsOf = (m) => (grams[m.batching_detail_id] === undefined ? DEFAULT_G : grams[m.batching_detail_id]);
  const collect = async (b) => {
    const items = b.materials.filter((m) => m.can_collect && Number(gramsOf(m)) > 0).map((m) => ({ batching_detail_id: m.batching_detail_id, sample_qty_g: gramsOf(m) }));
    setBusy(b.batch_id); setRowErr({});
    try {
      await api.post(`/lab-samples/moisture-batches/${b.batch_id}/collect`, { items });
      toast(`${items.length} sample${items.length === 1 ? '' : 's'} collected for ${b.batch_no}`);
      setFolded((p) => ({ ...p, [b.batch_id]: false }));
      await load();
    } catch (e) { setRowErr({ [b.batch_id]: errMsg(e) }); }
    setBusy(null);
  };

  const line = (b, m) => {
    const [text, tone] = MATERIAL_STATE[m.state] || [m.state, 'grey'];
    const name = <View style={{ flex: 1, minWidth: 0 }}><Text style={s.name}>{m.material_name}</Text><Text style={s.sub}>{m.sample_no || m.material_code}</Text></View>;
    const sample = m.can_collect && canEnter ? (
      <View style={s.gBox}>
        <TextInput value={gramsOf(m)} onChangeText={(x) => setGrams((p) => ({ ...p, [m.batching_detail_id]: decimal(x) }))} keyboardType="decimal-pad" selectTextOnFocus placeholder="0" placeholderTextColor={COLORS.greyLight}
          accessibilityLabel={`Sample grams of ${m.material_name}`} style={s.gInput} />
        <Text style={s.gUnit}>g</Text>
      </View>
    ) : <Text style={s.val}>{m.sample_qty_g == null ? '-' : `${fmt(m.sample_qty_g)} g`}</Text>;
    const pct = <Text style={[s.val, m.moisture_pct != null && { fontWeight: '900', color: COLORS.text }]}>{m.moisture_pct == null ? '-' : `${m.moisture_pct} %`}</Text>;
    const main = ['TO_TEST', 'FAILED', 'REJECTED'].includes(m.state);
    const act = !!m.sample_id && (
      <Pressable onPress={() => onOpen(b, m)} accessibilityRole="button" accessibilityLabel={`${ACTION[m.state]} ${m.material_name}`} style={({ hovered }) => [s.act, main && s.actOn, hovered && { opacity: 0.88 }]}>
        <Text style={[s.actT, main && { color: '#fff' }]}>{ACTION[m.state]}</Text><MCI name="chevron-right" size={17} color={main ? '#fff' : COLORS.primary} />
      </Pressable>
    );
    if (!wide) {
      return (
        <View key={m.batching_detail_id} style={s.row1}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>{name}{m.can_collect && canEnter ? sample : act}</View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginTop: 6 }}>
            <Badge tone={tone} text={text} />
            <Text style={[s.sub, { marginLeft: 10 }]}>{[`${fmt(m.weighed_kg)} kg`, m.sample_qty_g != null && `Sample ${fmt(m.sample_qty_g)} g`, m.moisture_pct != null && `Moisture ${m.moisture_pct} %`].filter(Boolean).join(' · ')}</Text>
          </View>
        </View>
      );
    }
    return (
      <View key={m.batching_detail_id} style={s.row}>
        {name}
        <View style={{ width: W.kg, alignItems: 'flex-end' }}><Text style={s.val}>{`${fmt(m.weighed_kg)} kg`}</Text></View>
        <View style={{ width: W.g, alignItems: 'flex-end' }}>{sample}</View>
        <View style={{ width: W.pct, alignItems: 'flex-end' }}>{pct}</View>
        <View style={{ width: W.st, paddingLeft: 24 }}><Badge tone={tone} text={text} /></View>
        <View style={{ width: W.act, alignItems: 'flex-end' }}>{act}</View>
      </View>
    );
  };

  const card = (b, k) => {
    const open = folded[b.batch_id] === undefined ? k === 0 : !folded[b.batch_id];
    const todo = b.materials.filter((m) => m.can_collect);
    const ready = todo.filter((m) => Number(gramsOf(m)) > 0).length;
    const done = b.approved === b.total;
    const test = b.materials.filter((m) => m.state === 'TO_TEST').length;
    const wait = b.materials.filter((m) => m.state === 'WAITING_APPROVAL').length;
    const bad = b.materials.filter((m) => ['FAILED', 'REJECTED'].includes(m.state)).length;
    const info = done ? 'All approved' : [todo.length && `${todo.length} to collect`, test && `${test} to test`, wait && `${wait} waiting for approval`, bad && `${bad} to retest`].filter(Boolean).join(' · ') || 'In progress';
    return (
      <View key={b.batch_id} style={[s.card, open && !done && { borderColor: COLORS.primary }]}>
        <Pressable onPress={() => setFolded((p) => ({ ...p, [b.batch_id]: open }))} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`${b.batch_no}, ${info}`}
          style={({ hovered }) => [s.cardHead, hovered && { backgroundColor: COLORS.surface2 }]}>
          <View style={[s.tile, done && { backgroundColor: COLORS.okBg }]}><MCI name={done ? 'check-all' : 'water-percent'} size={22} color={done ? COLORS.ok : COLORS.primary} /></View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.batch}>{b.batch_no}</Text>
            <Text style={s.sub}>{`${b.product_name} · ${fmt(b.qty_kg)} kg · ${dmy(b.production_date)}`}</Text>
          </View>
          <View style={{ alignItems: 'flex-end', marginLeft: 12 }}>
            <Text style={[s.count, done && { color: COLORS.ok }]}>{`${b.approved} of ${b.total} approved`}</Text>
            {wide && <Text style={[s.sub, { color: done ? COLORS.ok : bad ? COLORS.danger : COLORS.warn }]}>{info}</Text>}
          </View>
          <MCI name={open ? 'chevron-up' : 'chevron-down'} size={24} color={COLORS.grey} style={{ marginLeft: 10 }} />
        </Pressable>
        <View style={s.bar}><View style={{ height: 4, width: `${b.total ? (b.approved / b.total) * 100 : 0}%`, backgroundColor: COLORS.ok }} /></View>
        {open && (
          <View>
            {wide && (
              <View style={[s.row, s.head]}>
                <Text style={[s.th, { flex: 1 }]}>Raw material</Text>
                <Text style={[s.th, { width: W.kg, textAlign: 'right' }]}>In batch</Text>
                <Text style={[s.th, { width: W.g, textAlign: 'right' }]}>Sample</Text>
                <Text style={[s.th, { width: W.pct, textAlign: 'right' }]}>Moisture</Text>
                <Text style={[s.th, { width: W.st, paddingLeft: 24 }]}>Status</Text>
                <View style={{ width: W.act }} />
              </View>
            )}
            {b.materials.map((m) => line(b, m))}
            {todo.length > 0 && canEnter && (
              <View style={s.foot}>
                <Text style={[s.sub, { flexGrow: 1, flexShrink: 1, marginRight: 12 }]}>Change the grams if needed. Leave a box empty to collect that material later.</Text>
                <Button mode="contained" icon="test-tube" buttonColor={COLORS.primary} disabled={!ready || busy !== null} loading={busy === b.batch_id} onPress={() => collect(b)} style={{ borderRadius: 10 }} contentStyle={{ height: 44 }}>
                  {ready === b.total ? `Collect all ${ready} samples` : `Collect ${ready} sample${ready === 1 ? '' : 's'}`}
                </Button>
              </View>
            )}
            {!!rowErr[b.batch_id] && <View style={{ paddingHorizontal: 16, paddingBottom: 12 }}><ErrorBox text={rowErr[b.batch_id]} /></View>}
          </View>
        )}
      </View>
    );
  };

  const items = data ? data.items : [];
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: pad, paddingTop: 12, paddingBottom: 60 }}>
      <View style={{ flexDirection: wide ? 'row' : 'column', alignItems: wide ? 'center' : 'stretch', justifyContent: 'space-between' }}>
        <FilterChips value={view} onChange={(x) => { setView(x); setPage(1); setFolded({}); }} options={[{ value: 'open', label: 'To do', count: data ? data.summary.open : undefined }, { value: 'all', label: 'All batches', count: data ? data.summary.all : undefined }]} />
        <View style={[s.find, !wide && { width: '100%', marginTop: 8 }]}>
          <MCI name="magnify" size={19} color={COLORS.grey} />
          <TextInput value={search} onChangeText={(x) => { setSearch(x); setPage(1); }} placeholder="Batch no / product" placeholderTextColor={COLORS.grey} accessibilityLabel="Search batch or product" style={s.findT} />
        </View>
      </View>
      <ErrorBox text={err} />
      {!data && <ActivityIndicator color={COLORS.primary} style={{ margin: 40 }} />}
      {!!data && !items.length && !err && (
        <View style={{ paddingTop: 30 }}>
          <EmptyView icon="water-percent" title={q ? 'No batch found' : view === 'open' ? 'Nothing to test now' : 'No batches yet'}
            message={q ? 'Try another batch number or product.' : 'A batch comes here after Batching when its recipe has the Moisture Test ticked.'} />
        </View>
      )}
      {items.map(card)}
      {!!data && items.length < data.total && <Button mode="text" onPress={() => setPage((p) => p + 1)} style={{ alignSelf: 'center', marginTop: 10 }}>{`Show more (${data.total - items.length})`}</Button>}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  find: { flexDirection: 'row', alignItems: 'center', width: 280, height: 42, borderWidth: 1, borderColor: COLORS.border, borderRadius: 11, backgroundColor: '#fff', paddingHorizontal: 12 },
  findT: { flex: 1, minWidth: 0, height: '100%', marginLeft: 8, fontSize: 14, fontWeight: '600', color: COLORS.text, outlineStyle: 'none' },
  card: { marginTop: 12, borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 14, backgroundColor: '#fff', overflow: 'hidden' },
  cardHead: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 13 },
  tile: { width: 42, height: 42, borderRadius: 12, backgroundColor: COLORS.primarySoft, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  batch: { fontSize: 16.5, fontWeight: '800', color: COLORS.text },
  count: { fontSize: 14.5, fontWeight: '800', color: COLORS.text },
  bar: { height: 4, backgroundColor: COLORS.greyBg },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 60, paddingHorizontal: 16, borderTopWidth: 1, borderTopColor: COLORS.line },
  row1: { paddingHorizontal: 14, paddingVertical: 11, borderTopWidth: 1, borderTopColor: COLORS.line },
  head: { minHeight: 38, backgroundColor: COLORS.surface2, borderTopWidth: 0 },
  th: { fontSize: 12.5, fontWeight: '700', color: COLORS.grey },
  name: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  sub: { fontSize: 12.5, fontWeight: '600', color: COLORS.grey, marginTop: 1 },
  val: { fontSize: 14, fontWeight: '700', color: COLORS.textSoft, fontVariant: ['tabular-nums'] },
  gBox: { width: 92, height: 40, flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 10, backgroundColor: '#fff', paddingHorizontal: 9 },
  gInput: { flex: 1, minWidth: 0, height: '100%', textAlign: 'right', fontSize: 15, fontWeight: '800', color: COLORS.text, outlineStyle: 'none' },
  gUnit: { marginLeft: 5, fontSize: 13, fontWeight: '700', color: COLORS.grey },
  act: { flexDirection: 'row', alignItems: 'center', height: 36, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff', paddingLeft: 12, paddingRight: 7 },
  actOn: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  actT: { fontSize: 13.5, fontWeight: '800', color: COLORS.primary, marginRight: 2 },
  foot: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, borderTopWidth: 1, borderTopColor: COLORS.line, backgroundColor: COLORS.surface2, paddingHorizontal: 16, paddingVertical: 11 },
});
