import React, { useEffect, useState } from 'react';
import { View, ScrollView, Pressable, StyleSheet } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../api';
import ModalShell from './ModalShell';
import LinesTable from './purchase/LinesTable';
import { ViewLabel } from './ViewParts';
import FilterChips from './FilterChips';
import EmptyView from './EmptyView';
import { COLORS, FONT, SHADOW, VIEW, fmt } from '../theme';

// Bundling > History: one card per batch + pack size showing Packed / Bundled / Not bundled.
// "View history" lists every bundling entry of that pack size with the running total.
const dmy = (d) => { const m = /(\d{4})-(\d{2})-(\d{2})/.exec(String(d || '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : (d || '–'); };
const stateOf = (r) => (r.left_pcs === 0 ? { label: 'Completed', color: COLORS.ok, bg: COLORS.okBg, icon: 'check-circle-outline' }
  : r.bundled_pcs === 0 ? { label: 'Not started', color: COLORS.grey, bg: COLORS.greyBg, icon: 'timer-sand-empty' }
    : { label: 'Partly bundled', color: COLORS.warn, bg: COLORS.warnBg, icon: 'progress-clock' });
const pctOf = (r) => (r.packed_pcs > 0 ? Math.min(Math.round((r.bundled_pcs / r.packed_pcs) * 100), 100) : 0);
// packets that left without being bagged (taken by a stall)
const stallOf = (r) => Math.max(r.packed_pcs - r.bundled_pcs - r.left_pcs, 0);

const Badge = ({ st }) => (
  <View style={[s.badge, { backgroundColor: st.bg }]}>
    <MCI name={st.icon} size={13} color={st.color} />
    <Text style={[s.badgeText, { color: st.color }]}>{st.label}</Text>
  </View>
);
const Bar = ({ pct }) => <View style={s.track}><View style={[s.fill, { width: `${pct}%` }]} /></View>;
const Figures = ({ r }) => (
  <View style={s.figs}>
    {[['Packed', r.packed_pcs, COLORS.text, COLORS.surface2], ['Bundled', r.bundled_pcs, COLORS.ok, COLORS.okBg], ['Not bundled', r.left_pcs, COLORS.warn, COLORS.warnBg]].map(([label, value, color, bg]) => (
      <View key={label} style={[s.fig, { backgroundColor: bg }]}>
        <Text style={s.figLabel}>{label}</Text>
        <Text style={[s.figValue, { color }]}>{fmt(value)}</Text>
      </View>
    ))}
  </View>
);

function ViewModal({ row, onDismiss }) {
  const [items, setItems] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    setItems(null); setErr('');
    if (!row) return undefined;
    let live = true;
    (async () => {
      try {
        let all = []; let page = 1; let pages = 1;
        do {
          const d = (await api.get('/bundling', { params: { batch_id: row.batch_id, page, limit: 100 } })).data.data;
          all = all.concat(d.items); pages = d.total_pages; page += 1;
        } while (page <= pages);
        // oldest first, so the running total reads top to bottom
        const mine = all.filter((x) => x.sku_code === row.sku_code && x.status !== 'CANCELLED').reverse();
        let total = 0;
        if (live) setItems(mine.map((x) => { total += Number(x.total_pcs); return { ...x, total }; }));
      } catch (e) { if (live) setErr(errMsg(e)); }
    })();
    return () => { live = false; };
  }, [row && row.key]);

  return (
    <ModalShell visible={!!row} onDismiss={onDismiss} icon="history" color={VIEW.main} maxWidth={VIEW.lg}
      title={row ? `${row.batch_no} · ${row.label}` : 'History'} subtitle={row ? row.product_name : ''}>
      {!!row && (
        <View>
          <Figures r={row} />
          <Bar pct={pctOf(row)} />
          <Text style={s.hint}>{`${pctOf(row)}% bundled`}{stallOf(row) > 0 ? ` · ${fmt(stallOf(row))} packets went to stalls without bundling` : ''}</Text>

          <ViewLabel text="Bundling entries" icon="package-variant" />
          {!!err && <Text style={{ color: COLORS.danger }}>{err}</Text>}
          {!items && !err && <ActivityIndicator color={COLORS.primary} style={{ margin: 16 }} />}
          {!!items && (
            <LinesTable rows={items} empty="Nothing bundled yet. All packed packets are waiting." columns={[
              { key: 'bundle_date', label: 'Date', flex: 1, render: (x) => dmy(x.bundle_date) },
              { key: 'bundle_count', label: 'Bags', flex: 1, bold: true, render: (x) => `${fmt(x.bundle_count)} × ${fmt(x.pcs_per_bundle)}` },
              { key: 'operator_name', label: 'By', flex: 1.3, render: (x) => [x.operator_name, x.remarks].filter(Boolean).join(' · ') },
              { key: 'total_pcs', label: 'Packets', flex: 0.9, align: 'right', bold: true, render: (x) => fmt(x.total_pcs) },
              { key: 'total', label: 'Total so far', flex: 1, align: 'right', render: (x) => fmt(x.total), color: () => COLORS.ok },
            ]} />
          )}
        </View>
      )}
    </ModalShell>
  );
}

export default function BundlingHistory({ batches }) {
  const [filter, setFilter] = useState('ALL');
  const [openKey, setOpenKey] = useState(null);
  const rows = batches.flatMap((b) => (b.lots || []).map((l) => ({
    ...l, key: `${b.batch_id}:${l.packing_rate_id}`, batch_id: b.batch_id, batch_no: l.batch_no || b.batch_no, product_name: b.product_name,
  })));
  const pending = rows.filter((r) => r.left_pcs > 0);
  const done = rows.filter((r) => r.left_pcs === 0);
  const shown = filter === 'PENDING' ? pending : filter === 'DONE' ? done : rows;
  const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
  const chips = [{ value: 'ALL', label: `All (${rows.length})` }, { value: 'PENDING', label: `Pending (${pending.length})` }, { value: 'DONE', label: `Completed (${done.length})` }];

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16 }}>
      <Figures r={{ packed_pcs: sum('packed_pcs'), bundled_pcs: sum('bundled_pcs'), left_pcs: sum('left_pcs') }} />
      <View style={{ marginVertical: 12 }}><FilterChips options={chips} value={filter} onChange={setFilter} /></View>
      {!shown.length && <EmptyView icon="history" title="Nothing here" message="Packed batches appear here." />}
      <View style={s.grid}>
        {shown.map((r) => {
          const st = stateOf(r);
          return (
            <View key={r.key} style={[s.card, { borderTopColor: st.color }]}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.batch} numberOfLines={1}>{r.batch_no}</Text>
                  <Text style={s.sub} numberOfLines={1}>{`${r.product_name} · ${r.label}`}</Text>
                </View>
                <Badge st={st} />
              </View>
              <Figures r={r} />
              <Bar pct={pctOf(r)} />
              <Text style={s.hint}>{`${fmt(r.bundled_pcs)} of ${fmt(r.packed_pcs)} packets bundled (${pctOf(r)}%)`}</Text>
              <Pressable onPress={() => setOpenKey(r.key)} accessibilityRole="button" accessibilityLabel={`View history of ${r.batch_no} ${r.label}`}
                style={({ hovered }) => [s.view, hovered && { backgroundColor: COLORS.primarySoft, borderColor: COLORS.primary }]}>
                <MCI name="eye-outline" size={17} color={COLORS.primary} />
                <Text style={s.viewText}>View history</Text>
              </Pressable>
            </View>
          );
        })}
      </View>
      <ViewModal row={rows.find((r) => r.key === openKey) || null} onDismiss={() => setOpenKey(null)} />
    </ScrollView>
  );
}

const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6 },
  card: { flexGrow: 1, flexBasis: 300, maxWidth: 440, margin: 6, padding: 16, borderRadius: 16, borderWidth: 1, borderTopWidth: 3, borderColor: COLORS.border, backgroundColor: COLORS.surface, ...SHADOW.sm },
  batch: { fontFamily: FONT.display, fontSize: 17, fontWeight: '800', color: COLORS.text },
  sub: { fontSize: 12.5, fontWeight: '500', color: COLORS.grey, marginTop: 2 },
  badge: { flexDirection: 'row', alignItems: 'center', borderRadius: 7, paddingHorizontal: 8, paddingVertical: 3, marginLeft: 8 },
  badgeText: { fontSize: 11, fontWeight: '700', marginLeft: 4 },
  figs: { flexDirection: 'row', marginHorizontal: -4, marginVertical: 10 },
  fig: { flex: 1, marginHorizontal: 4, paddingVertical: 10, paddingHorizontal: 10, borderRadius: 10 },
  figLabel: { fontSize: 11.5, fontWeight: '700', color: COLORS.grey },
  figValue: { fontFamily: FONT.display, fontSize: 21, fontWeight: '800', marginTop: 2, fontVariant: ['tabular-nums'] },
  track: { height: 8, borderRadius: 4, backgroundColor: COLORS.greyBg, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4, backgroundColor: COLORS.ok },
  hint: { fontSize: 12, fontWeight: '500', color: COLORS.grey, marginTop: 6 },
  view: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: 38, marginTop: 12, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border },
  viewText: { marginLeft: 6, fontSize: 13.5, fontWeight: '700', color: COLORS.primary },
});