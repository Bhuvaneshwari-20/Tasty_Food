import React, { useState } from 'react';
import { View, ScrollView, Pressable, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import Badge from '../Badge';
import { salesStatusOf, kgOf } from '../../sales';
import { COLORS } from '../../theme';

const nf = (n) => Number(n || 0).toLocaleString('en-IN');
const dmy = (t) => String(t || '').split('-').reverse().join('-');
const sum = (l, f) => l.reduce((a, x) => a + f(x), 0);
const groupBy = (list, f) => { const m = new Map(); list.forEach((x) => { const k = f(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }); return [...m.values()]; };
const orderCount = (l) => new Set(l.map((r) => r.order_id)).size;
// a closed order gives nothing more
const toGive = (r) => (r.status === 'CLOSED' ? 0 : Math.max(r.free_pcs - r.free_given, 0));
const figures = (l) => ({ orders: orderCount(l), paid: sum(l, (r) => r.paid_pcs), free: sum(l, (r) => r.free_pcs), given: sum(l, (r) => r.free_given), left: sum(l, toGive) });

const COLS = [['Product', 230], ['Pack', 90], ['Ordered', 100, 1], ['Free', 90, 1], ['Total', 100, 1], ['Free given', 100, 1], ['Free to give', 110, 1]];
const W = COLS.reduce((a, c) => a + c[1], 0);
const Row = ({ cells, head }) => (
  <View style={[s.row, head && s.rowHead]}>
    {cells.map((c, i) => (
      <Text key={COLS[i][0]} numberOfLines={2} style={[head ? s.th : s.td, { width: COLS[i][1], flexGrow: i ? 0 : 1, textAlign: COLS[i][2] ? 'right' : 'left' }, c && c.color && { color: c.color, fontWeight: '800' }]}>{c && c.color ? c.t : c}</Text>
    ))}
  </View>
);
const Tile = ({ icon, color, bg, label, value, sub }) => (
  <View style={s.tile}>
    <View style={[s.tileIcon, { backgroundColor: bg }]}><MCI name={icon} size={22} color={color} /></View>
    <View style={{ flex: 1, minWidth: 0, marginLeft: 12 }}>
      <Text style={s.tileL}>{label}</Text><Text style={[s.tileV, { color }]}>{value}</Text><Text style={s.tileS}>{sub}</Text>
    </View>
  </View>
);
const Fig = ({ label, value, color }) => <View style={s.fig}><Text style={s.figL}>{label}</Text><Text style={[s.figV, color && { color }]}>{nf(value)}</Text></View>;

// "Orders + free" of the customer sales report: totals on top, then one card per customer with every order inside (tap a customer to fold it)
export default function OrdersFreeView({ orders, customers }) {
  const [shut, setShut] = useState({});
  const all = figures(orders);
  const C = new Map(customers.map((c) => [c.id, c]));
  const list = groupBy(orders, (r) => r.customer_id).sort((a, b) => figures(b).paid - figures(a).paid);   // biggest customer first
  return (
    <View>
      <View style={s.tiles}>
        <Tile icon="receipt-text-outline" color={COLORS.info} bg={COLORS.infoBg} label="Orders" value={nf(all.orders)} sub={`${list.length} customer${list.length === 1 ? '' : 's'}`} />
        <Tile icon="package-variant-closed" color={COLORS.text} bg={COLORS.greyBg} label="Packets ordered" value={nf(all.paid)} sub="Without free packets" />
        <Tile icon="gift-outline" color={COLORS.green} bg={COLORS.greenBg} label="Free packets" value={nf(all.free)} sub={`${nf(all.given)} given`} />
        <Tile icon="clock-outline" color={COLORS.warn} bg={COLORS.warnBg} label="Free to give" value={nf(all.left)} sub="Not invoiced yet" />
      </View>
      {!list.length && <View style={s.card}><Text style={s.none}>No orders in this period</Text></View>}
      {list.map((l) => {
        const id = l[0].customer_id; const c = C.get(id) || {}; const f = figures(l); const open = !shut[id];
        return (
          <View key={id} style={s.card}>
            <Pressable onPress={() => setShut((p) => ({ ...p, [id]: open }))} accessibilityRole="button" accessibilityLabel={`${open ? 'Hide' : 'Show'} the orders of ${c.customer_name}`} style={s.cardHead}>
              <View style={s.who}>
                <View style={s.avatar}><Text style={s.avatarT}>{String(c.customer_name || '-').charAt(0).toUpperCase()}</Text></View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.name} numberOfLines={1}>{c.customer_name || '-'}</Text>
                  <Text style={s.sub}>{`${f.orders} order${f.orders === 1 ? '' : 's'}${c.city ? ` · ${c.city}` : ''}`}</Text>
                </View>
              </View>
              <View style={s.figs}>
                <Fig label="Ordered" value={f.paid} /><Fig label="Free" value={f.free} color={COLORS.green} /><Fig label="Free to give" value={f.left} color={f.left ? COLORS.warn : COLORS.grey} />
                <MCI name={open ? 'chevron-up' : 'chevron-down'} size={24} color={COLORS.grey} />
              </View>
            </Pressable>
            {open && groupBy(l, (r) => r.order_id).map((o) => {
              const st = salesStatusOf('order', o[0].status);
              return (
                <View key={o[0].order_id} style={s.order}>
                  <View style={s.orderHead}>
                    <Text style={s.orderNo}>{o[0].order_no}</Text><Text style={s.orderDate}>{dmy(o[0].order_date)}</Text><Badge tone={st.tone} text={st.label} />
                  </View>
                  <ScrollView horizontal style={s.table} contentContainerStyle={{ flexGrow: 1 }}>
                    <View style={{ minWidth: W + 24, flexGrow: 1 }}>
                      <Row head cells={COLS.map((x) => x[0])} />
                      {o.map((r, i) => (
                        <Row key={i} cells={[r.product_name, r.weight_grams >= 1000 ? `${kgOf(1, r.weight_grams)} kg` : `${r.weight_grams} g`, nf(r.paid_pcs), r.free_pcs ? { t: nf(r.free_pcs), color: COLORS.green } : '-',
                          nf(r.paid_pcs + r.free_pcs), r.free_given ? nf(r.free_given) : '-', toGive(r) ? { t: nf(toGive(r)), color: COLORS.warn } : '-']} />
                      ))}
                    </View>
                  </ScrollView>
                </View>
              );
            })}
          </View>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -5, marginTop: 6 },
  tile: { flexGrow: 1, flexBasis: 150, margin: 5, flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, padding: 14 },
  tileIcon: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  tileL: { fontSize: 13, fontWeight: '600', color: COLORS.grey },
  tileV: { fontSize: 24, fontWeight: '800', fontVariant: ['tabular-nums'] },
  tileS: { fontSize: 12, fontWeight: '600', color: COLORS.grey },
  card: { marginTop: 12, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, overflow: 'hidden' },
  cardHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', padding: 14, backgroundColor: COLORS.surface2 },
  who: { flexGrow: 1, flexShrink: 1, flexBasis: 220, flexDirection: 'row', alignItems: 'center', marginVertical: 2 },
  avatar: { width: 42, height: 42, borderRadius: 12, marginRight: 12, backgroundColor: COLORS.primarySoft, alignItems: 'center', justifyContent: 'center' },
  avatarT: { fontSize: 18, fontWeight: '800', color: COLORS.primary },
  name: { fontSize: 16.5, fontWeight: '800', color: COLORS.text },
  sub: { fontSize: 12.5, fontWeight: '600', color: COLORS.grey, marginTop: 1 },
  figs: { flexDirection: 'row', alignItems: 'center', marginVertical: 2 },
  fig: { minWidth: 82, marginRight: 12, alignItems: 'flex-end' },
  figL: { fontSize: 11.5, fontWeight: '600', color: COLORS.grey },
  figV: { fontSize: 17, fontWeight: '800', color: COLORS.text, fontVariant: ['tabular-nums'] },
  order: { padding: 14, borderTopWidth: 1, borderTopColor: COLORS.line },
  orderHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 },
  orderNo: { fontSize: 14.5, fontWeight: '800', color: COLORS.text, marginRight: 12 },
  orderDate: { fontSize: 13, fontWeight: '600', color: COLORS.grey, marginRight: 12 },
  table: { flexGrow: 0, borderWidth: 1, borderColor: COLORS.line, borderRadius: 10 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 42, paddingHorizontal: 12, borderTopWidth: 1, borderTopColor: COLORS.line },
  rowHead: { minHeight: 36, borderTopWidth: 0, backgroundColor: COLORS.surface2 },
  th: { fontSize: 12, fontWeight: '700', color: COLORS.grey },
  td: { fontSize: 14, fontWeight: '600', color: COLORS.text, fontVariant: ['tabular-nums'] },
  none: { padding: 28, textAlign: 'center', fontSize: 14, fontWeight: '600', color: COLORS.grey },
});
