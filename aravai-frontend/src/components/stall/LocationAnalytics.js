import React, { useMemo, useState } from 'react';
import { View, ScrollView, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import StatCard from '../StatCard';
import FilterChips from '../FilterChips';
import { n } from '../../stall';
import { COLORS, SHADOW, fmt, money } from '../../theme';

// Location analytics for Stall Reports. Everything is drawn from the two arrays of GET /stalls/reports/summary:
//   locations = location_wise_sales    rows = location_product_wise      (no chart library: bars and heat-map are plain Views)
const METRICS = [{ value: 'sold', label: 'Packets sold' }, { value: 'sales', label: 'Sales ₹' }];
const prodName = (r) => `${r.product_name} ${r.packing_size_label || ''}`.trim();
const pct = (a, b) => (n(b) > 0 ? Math.round((n(a) / n(b)) * 100) : 0);

function Bar({ ratio, color = COLORS.primary, h = 12 }) {
  return (
    <View style={{ flex: 1, height: h, borderRadius: h / 2, backgroundColor: COLORS.greyBg, overflow: 'hidden' }}>
      <View style={{ width: `${Math.max(ratio > 0 ? 3 : 0, Math.min(100, ratio * 100))}%`, height: h, borderRadius: h / 2, backgroundColor: color }} />
    </View>
  );
}

function Section({ icon, title, sub, children, right }) {
  return (
    <View style={[s.card, SHADOW.sm]}>
      <View style={s.secHead}>
        <View style={s.secIcon}><MCI name={icon} size={17} color={COLORS.primary} /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.secTitle}>{title}</Text>
          {!!sub && <Text style={s.secSub}>{sub}</Text>}
        </View>
        {right}
      </View>
      {children}
    </View>
  );
}

export default function LocationAnalytics({ locations = [], rows = [], wide, view = 'all' }) {   // view: 'locations' | 'locprod' | 'all'
  const [metric, setMetric] = useState('sold');

  const A = useMemo(() => {
    const val = (o) => (metric === 'sold' ? n(o.sold) : n(o.sales_amount));
    const show = (x) => (metric === 'sold' ? `${fmt(x)} pkt` : money(x));
    const locs = locations.map((l) => ({ ...l, sold: n(l.sold), issued: n(l.issued), returned: n(l.returned), sales_amount: n(l.sales_amount), stalls: n(l.stalls) }))
      .sort((a, b) => val(b) - val(a));
    const totalVal = locs.reduce((a, l) => a + val(l), 0);
    const totalSold = locs.reduce((a, l) => a + l.sold, 0);
    const totalIssued = locs.reduce((a, l) => a + l.issued, 0);
    const maxLoc = Math.max(...locs.map(val), 0);

    // products: one entry per product + pack, with its value in every location
    const prods = new Map();
    let maxCell = 0;
    rows.forEach((r) => {
      const k = String(r.packing_rate_id);
      const p = prods.get(k) || { key: k, name: prodName(r), total: 0, cells: new Map() };
      const v = val({ sold: n(r.sold), sales_amount: n(r.sales_amount) });
      p.total += v; p.cells.set(r.location, (p.cells.get(r.location) || 0) + v);
      prods.set(k, p);
      maxCell = Math.max(maxCell, p.cells.get(r.location));
    });
    const prodList = [...prods.values()].sort((a, b) => b.total - a.total);
    prodList.forEach((p) => { let top = null; p.cells.forEach((v, loc) => { if (!top || v > top.v) top = { loc, v }; }); p.top = top; });

    // per location: its products, best first
    const perLoc = locs.map((l) => ({
      ...l, share: pct(val(l), totalVal),
      items: prodList.map((p) => ({ name: p.name, v: p.cells.get(l.location) || 0 })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v),
    }));

    // plain-language findings
    const insights = [];
    if (locs.length && totalVal > 0) {
      insights.push({ icon: 'trophy-outline', color: COLORS.ok, text: `${locs[0].location} leads with ${show(val(locs[0]))} (${pct(val(locs[0]), totalVal)}% of all stall ${metric === 'sold' ? 'packets' : 'sales'}).` });
    }
    if (prodList.length && prodList[0].total > 0) {
      insights.push({ icon: 'star-outline', color: COLORS.accentDeep, text: `${prodList[0].name} is the best seller (${show(prodList[0].total)}), strongest in ${prodList[0].top.loc} (${show(prodList[0].top.v)}).` });
    }
    const weak = locs.filter((l) => l.issued > 0).map((l) => ({ ...l, rate: pct(l.sold, l.issued) })).sort((a, b) => a.rate - b.rate)[0];
    if (weak && weak.rate < 60) {
      insights.push({ icon: 'alert-outline', color: COLORS.danger, text: `${weak.location}: only ${weak.rate}% of the packets taken were sold (${fmt(weak.sold)} of ${fmt(weak.issued)}). Consider sending less stock here.` });
    }
    const spread = prodList.filter((p) => p.cells.size > 1 && p.total > 0).map((p) => {
      const vals = [...p.cells.entries()].sort((a, b) => b[1] - a[1]);
      return { name: p.name, hi: vals[0], lo: vals[vals.length - 1], gap: vals[0][1] - vals[vals.length - 1][1] };
    }).sort((a, b) => b.gap - a.gap)[0];
    if (spread && spread.gap > 0) {
      insights.push({ icon: 'swap-horizontal', color: COLORS.info, text: `${spread.name} sells ${show(spread.hi[1])} in ${spread.hi[0]} but only ${show(spread.lo[1])} in ${spread.lo[0]}.` });
    }

    return { show, val, locs, perLoc, prodList, totalVal, totalSold, totalIssued, maxLoc, maxCell, insights };
  }, [locations, rows, metric]);

  if (!A.locs.length) return null;
  const cols = A.prodList.slice(0, wide ? 12 : 8);
  const best = A.prodList[0];
  const tiles = [
    { icon: 'map-marker-multiple-outline', color: COLORS.primary, label: 'Locations', value: fmt(A.locs.length), hint: `${fmt(A.locs.reduce((a, l) => a + l.stalls, 0))} stalls` },
    { icon: 'trophy-outline', color: COLORS.ok, label: 'Top Location', value: A.locs[0].location, hint: A.show(A.val(A.locs[0])) },
    { icon: 'cart-arrow-up', color: COLORS.info, label: 'Packets Sold', value: fmt(A.totalSold), hint: `${pct(A.totalSold, A.totalIssued)}% of issued` },
    { icon: 'star-outline', color: COLORS.accentDeep, label: 'Best Product', value: best ? best.name : '–', hint: best ? A.show(best.total) : undefined },
  ];

  return (
    <View style={s.wrap}>
      <View style={s.tiles}>
        {tiles.map((t) => (
          <View key={t.label} style={{ width: wide ? '25%' : '50%', padding: 6 }}>
            <StatCard compact={!wide} icon={t.icon} color={t.color} label={t.label} value={t.value} hint={t.hint} />
          </View>
        ))}
      </View>

      <FilterChips value={metric} onChange={setMetric} options={METRICS} />

      {view !== 'locprod' && A.insights.length > 0 && (
        <Section icon="lightbulb-on-outline" title="Key findings" sub="Worked out from the stall sales in this period">
          {A.insights.map((x, i) => (
            <View key={i} style={s.insight}>
              <View style={[s.insIcon, { backgroundColor: `${x.color}18` }]}><MCI name={x.icon} size={15} color={x.color} /></View>
              <Text style={s.insText}>{x.text}</Text>
            </View>
          ))}
        </Section>
      )}

      {view !== 'locprod' && (
      <Section icon="chart-bar" title="Sales by location" sub={metric === 'sold' ? 'Packets sold at each location' : 'Sales amount at each location'}>
        {A.perLoc.map((l, i) => (
          <View key={l.location} style={s.barRow}>
            <Text style={[s.barLabel, wide && { width: 150 }]} numberOfLines={1}>{`${i + 1}. ${l.location}`}</Text>
            <Bar ratio={A.maxLoc > 0 ? A.val(l) / A.maxLoc : 0} color={i === 0 ? COLORS.ok : COLORS.primary} />
            <Text style={[s.barVal, wide && { width: 150 }]} numberOfLines={1}>{`${A.show(A.val(l))}  ·  ${l.share}%`}</Text>
          </View>
        ))}
      </Section>
      )}

      {view !== 'locations' && (<>
      <Section icon="storefront-outline" title="Product-wise sales in each location" sub="Which product sells how much in which location">
        <View style={wide ? s.grid : null}>
          {A.perLoc.map((l) => (
            <View key={l.location} style={[s.locBox, wide && { width: '50%' }]}>
              <View style={s.locBoxIn}>
                <View style={s.locHead}>
                  <MCI name="map-marker-outline" size={16} color={COLORS.primary} />
                  <Text style={s.locName} numberOfLines={1}>{l.location}</Text>
                  <Text style={s.locTot}>{A.show(A.val(l))}</Text>
                </View>
                <Text style={s.locSub}>{`${l.stalls} stall${l.stalls === 1 ? '' : 's'}  ·  ${pct(l.sold, l.issued)}% of issued packets sold`}</Text>
                {l.items.slice(0, 6).map((x) => (
                  <View key={x.name} style={s.itemRow}>
                    <Text style={s.itemName} numberOfLines={1}>{x.name}</Text>
                    <Bar ratio={A.maxCell > 0 ? x.v / A.maxCell : 0} color={COLORS.accentDeep} h={8} />
                    <Text style={s.itemVal}>{A.show(x.v)}</Text>
                  </View>
                ))}
                {l.items.length > 6 && <Text style={s.more}>{`+ ${l.items.length - 6} more products`}</Text>}
              </View>
            </View>
          ))}
        </View>
      </Section>

      {cols.length > 0 && (
        <Section icon="view-grid-outline" title="Location × Product heat map" sub="Darker = higher. Compare every product across every location">
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View>
              <View style={s.hmRow}>
                <View style={s.hmLoc} />
                {cols.map((p) => <View key={p.key} style={s.hmHead}><Text style={s.hmHeadT} numberOfLines={3}>{p.name}</Text></View>)}
              </View>
              {A.locs.map((l) => (
                <View key={l.location} style={s.hmRow}>
                  <View style={s.hmLoc}><Text style={s.hmLocT} numberOfLines={2}>{l.location}</Text></View>
                  {cols.map((p) => {
                    const v = p.cells.get(l.location) || 0;
                    const r = A.maxCell > 0 ? v / A.maxCell : 0;
                    return (
                      <View key={p.key} style={s.hmCell}>
                        {v > 0 && <View style={[StyleSheet.absoluteFill, { backgroundColor: COLORS.primary, opacity: 0.1 + r * 0.85, borderRadius: 8 }]} />}
                        <Text style={[s.hmVal, v === 0 && { color: COLORS.greyLight }, r > 0.55 && { color: '#fff' }]}>{v > 0 ? (metric === 'sold' ? fmt(v) : money(v)) : '–'}</Text>
                      </View>
                    );
                  })}
                </View>
              ))}
            </View>
          </ScrollView>
        </Section>
      )}
      </>)}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { marginBottom: 6 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6, marginBottom: 4 },
  card: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: COLORS.border, padding: 16, marginTop: 12 },
  secHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  secIcon: { width: 32, height: 32, borderRadius: 10, backgroundColor: COLORS.primarySoft, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  secTitle: { fontSize: 15.5, fontWeight: '800', color: COLORS.text, letterSpacing: -0.2 },
  secSub: { fontSize: 12.5, fontWeight: '500', color: COLORS.grey, marginTop: 1 },
  insight: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 9 },
  insIcon: { width: 26, height: 26, borderRadius: 8, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  insText: { flex: 1, fontSize: 13.5, lineHeight: 19, color: COLORS.textSoft, fontWeight: '500' },
  barRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  barLabel: { width: 96, fontSize: 13, fontWeight: '700', color: COLORS.text, marginRight: 8 },
  barVal: { width: 112, fontSize: 12, fontWeight: '700', color: COLORS.textSoft, marginLeft: 8, textAlign: 'right', fontVariant: ['tabular-nums'] },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6 },
  locBox: { width: '100%', padding: 6 },
  locBoxIn: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, padding: 12, backgroundColor: COLORS.surface2 || '#FAF7F3' },
  locHead: { flexDirection: 'row', alignItems: 'center' },
  locName: { flex: 1, marginLeft: 6, fontSize: 14.5, fontWeight: '800', color: COLORS.text },
  locTot: { fontSize: 13, fontWeight: '800', color: COLORS.ok, fontVariant: ['tabular-nums'] },
  locSub: { fontSize: 12, fontWeight: '500', color: COLORS.grey, marginTop: 2, marginBottom: 10 },
  itemRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 7 },
  itemName: { width: 112, fontSize: 12.5, fontWeight: '600', color: COLORS.textSoft, marginRight: 8 },
  itemVal: { width: 78, fontSize: 12, fontWeight: '700', color: COLORS.text, textAlign: 'right', marginLeft: 8, fontVariant: ['tabular-nums'] },
  more: { fontSize: 12, fontWeight: '600', color: COLORS.grey, marginTop: 2 },
  hmRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  hmLoc: { width: 104, paddingRight: 8 },
  hmLocT: { fontSize: 12.5, fontWeight: '800', color: COLORS.text },
  hmHead: { width: 92, paddingHorizontal: 4 },
  hmHeadT: { fontSize: 11.5, fontWeight: '700', color: COLORS.grey, textAlign: 'center' },
  hmCell: { width: 88, height: 40, marginHorizontal: 2, borderRadius: 8, backgroundColor: COLORS.greyBg, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  hmVal: { fontSize: 12.5, fontWeight: '800', color: COLORS.text, fontVariant: ['tabular-nums'] },
});