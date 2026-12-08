import React, { useCallback, useEffect, useState } from 'react';
import { View, ScrollView, Pressable, StyleSheet } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import useDebounce from '../../hooks/useDebounce';
import useLayout from '../../hooks/useLayout';
import PageToolbar from '../../components/PageToolbar';
import StatCard from '../../components/StatCard';
import Badge from '../../components/Badge';
import ModalShell from '../../components/ModalShell';
import { ErrorBox } from '../../components/FormBits';
import LinesTable from '../../components/purchase/LinesTable';
import OpeningStockModal from '../../components/sales/OpeningStockModal';
import FgStockCardModal from '../../components/sales/FgStockCardModal';
import DataTable, { CellMain, CellSub } from '../../components/ui/DataTable';
import { kgText, pktText } from '../../sales';
import { COLORS, colorFor, money, fmt } from '../../theme';

// Stock lots of one pack size (oldest first = the order invoices take them)
function LotsModal({ sku, onDismiss }) {
  return (
    <ModalShell visible={!!sku} onDismiss={onDismiss} icon="layers-outline" maxWidth={620}
      title={sku ? `${sku.product_name} · ${sku.packing_size_label}` : 'Lots'} subtitle={sku ? `${sku.sku_code} · stock lots, oldest first` : ''}>
      <View>
        {!!sku && !sku.lots.length && <Text style={s.sub}>No stock lots.</Text>}
        {!!sku && sku.lots.map((l) => (
          <View key={l.fg_stock_id} style={s.lot}>
            <View style={s.lotIcon}><MCI name={l.batch_id ? 'package-variant-closed' : 'warehouse'} size={17} color={COLORS.textSoft} /></View>
            <View style={{ flex: 1, marginLeft: 10, minWidth: 0 }}>
              <Text style={s.lotT} numberOfLines={1}>{l.batch_no}</Text>
              <Text style={s.sub} numberOfLines={1}>{[l.production_date, l.remarks].filter(Boolean).join(' · ')}</Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={s.lotT}>{pktText(l.available)}</Text>
              <Text style={s.sub}>{`${money(l.unit_cost)} / pkt`}</Text>
            </View>
          </View>
        ))}
      </View>
    </ModalShell>
  );
}

function Act({ icon, label, onPress, block }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={({ hovered }) => [s.act, block && s.actBlock, hovered && { borderColor: COLORS.primary, backgroundColor: COLORS.primarySoft }]}>
      <MCI name={icon} size={15} color={COLORS.primary} />
      <Text style={s.actT}>{label}</Text>
    </Pressable>
  );
}

export default function FinishedGoodsScreen() {
  const { can } = useAuth();
  const { toast } = useUi();
  const { isPhone } = useLayout();
  const [search, setSearch] = useState('');
  const dSearch = useDebounce(search, 400);
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [lots, setLots] = useState(null);
  const [ledger, setLedger] = useState(null);
  const [opening, setOpening] = useState(null); // { packingRateId } when the popup is open

  const load = useCallback(async () => {
    try { setD((await api.get('/sales/finished-goods', { params: { search: dSearch || undefined } })).data.data); setError(''); }
    catch (e) { setError(errMsg(e)); }
  }, [dSearch]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const refresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  const stateBadge = (it) => (it.shortage > 0 ? <Badge tone="danger" text={`Short ${fmt(it.shortage)}`} />
    : it.available > 0 ? <Badge tone="ok" text="In stock" /> : <Badge tone="grey" text="Empty" />);
  const actions = (it, block) => (
    <View style={[s.acts, block && { justifyContent: 'flex-start', flexWrap: 'wrap' }]}>
      <Act icon="layers-outline" label={`Lots (${it.lots.length})`} onPress={() => setLots(it)} block={block} />
      <Act icon="book-open-outline" label="Stock card" onPress={() => setLedger(it)} block={block} />
      {can('finished_goods', 'create') && <Act icon="plus" label="Opening" onPress={() => setOpening({ packingRateId: it.packing_rate_id })} block={block} />}
    </View>
  );

  const columns = [
    { key: 'product_name', title: 'Product · pack', flex: 2.6, render: (it) => (
      <CellMain title={`${it.product_name} · ${it.packing_size_label}`} sub={`${it.sku_code} · MRP ${money(it.mrp)}`} letter={it.product_name.trim().charAt(0).toUpperCase()} color={colorFor(it.product_name)} />
    ) },
    { key: 'available', title: 'In stock', flex: 1.1, align: 'right', sort: (it) => Number(it.available) || 0, render: (it) => (
      <CellSub align="right" text={`${fmt(it.available)} pkts`} sub={kgText(it.available_kg)} />
    ) },
    { key: 'produced', title: 'Made', flex: 0.6, align: 'right', mono: true, sort: (it) => Number(it.produced) || 0, render: (it) => fmt(it.produced) },
    { key: 'sold', title: 'Sold', flex: 0.6, align: 'right', mono: true, sort: (it) => Number(it.sold) || 0, render: (it) => fmt(it.sold) },
    { key: 'order_demand', title: 'Orders need', flex: 0.9, align: 'right', mono: true, sort: (it) => Number(it.order_demand) || 0, render: (it) => fmt(it.order_demand), color: (it) => (it.shortage > 0 ? COLORS.danger : COLORS.textSoft) },
    { key: 'stock_value', title: 'Value', flex: 1, align: 'right', mono: true, sort: (it) => Number(it.stock_value) || 0, render: (it) => money(it.stock_value) },
    { key: 'state', title: 'Status', flex: 1.3, sort: (it) => (it.shortage > 0 ? 0 : it.available > 0 ? 2 : 1), render: stateBadge },
    { key: 'actions', title: '', flex: can('finished_goods', 'create') ? 2.4 : 1.7, align: 'right', sort: false, render: (it) => actions(it, false) },
  ];

  const kpis = d && (
    <ScrollView horizontal={isPhone} showsHorizontalScrollIndicator={false} contentContainerStyle={!isPhone && { flex: 1 }} style={{ marginTop: isPhone ? 10 : 18, flexGrow: 0 }}>
      <View style={{ flexDirection: 'row', flex: isPhone ? undefined : 1 }}>
        {[
          ['package-variant-closed', '#A8670A', fmt(d.totals.packets), 'Packets in stock'],
          ['currency-inr', COLORS.green, money(d.totals.value), 'Stock value (cost)'],
          ['alert-circle-outline', d.totals.short_skus ? COLORS.danger : COLORS.ok, String(d.totals.short_skus), 'Sizes short for orders'],
        ].map(([icon, color, value, label], i) => (
          <View key={label} style={[isPhone ? { width: 170 } : { flex: 1 }, i > 0 && { marginLeft: 12 }]}>
            <StatCard compact={isPhone} icon={icon} color={color} value={value} label={label} />
          </View>
        ))}
      </View>
    </ScrollView>
  );

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar icon="warehouse" title="Finished Goods" desc="Packed stock per pack size. Packing adds to it, invoices take it out (oldest first)."
        search={search} onSearch={setSearch} placeholder="Search product / SKU"
        addLabel="Opening Stock" onAdd={can('finished_goods', 'create') ? () => setOpening({}) : null}>
        {kpis}
      </PageToolbar>

      <DataTable columns={columns} data={d ? d.items : []} keyExtractor={(it) => String(it.packing_rate_id)} noun="pack size"
        loading={!d && !error} error={error} onRetry={load} refreshing={refreshing} onRefresh={refresh}
        emptyIcon="warehouse" emptyTitle="No pack sizes" emptyMessage="Add a product size & MRP in Product & MRP first."
        card={(it) => ({
          letter: it.product_name.trim().charAt(0).toUpperCase(), color: colorFor(it.product_name),
          title: `${it.product_name} · ${it.packing_size_label}`, subtitle: `${it.sku_code} · MRP ${money(it.mrp)}`,
          right: `${fmt(it.available)} pkts`, rightSub: kgText(it.available_kg),
          meta: [
            { icon: 'factory', text: `Made ${pktText(it.produced)}  ·  Sold ${pktText(it.sold)}` },
            { icon: 'clipboard-list-outline', text: `Orders need ${pktText(it.order_demand)}`, color: it.shortage > 0 ? COLORS.danger : undefined },
            { icon: 'currency-inr', text: `Value ${money(it.stock_value)}` },
            it.shortage > 0 ? { icon: 'alert-outline', text: `${fmt(it.shortage)} packets more are needed for accepted orders. Raise a production request from the order.`, color: COLORS.danger, lines: 3 } : null,
            <View key="a" style={{ marginTop: 6 }}>{actions(it, true)}</View>,
          ],
          badges: [stateBadge(it)],
        })} />

      <LotsModal sku={lots} onDismiss={() => setLots(null)} />
      <FgStockCardModal sku={ledger} onDismiss={() => setLedger(null)} />
      <OpeningStockModal visible={!!opening} packingRateId={opening?.packingRateId} onDismiss={() => setOpening(null)}
        onSaved={(r) => { setOpening(null); load(); toast(`${r.quantity} packets of ${r.sku_code} added`); }} />
    </View>
  );
}

const s = StyleSheet.create({
  sub: { fontSize: 12.5, fontWeight: '500', color: COLORS.grey, marginTop: 1 },
  lot: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  lotIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: COLORS.greyBg, alignItems: 'center', justifyContent: 'center' },
  lotT: { fontSize: 13.5, fontWeight: '700', color: COLORS.text, fontVariant: ['tabular-nums'] },
  acts: { flexDirection: 'row', justifyContent: 'flex-end' },
  act: { flexDirection: 'row', alignItems: 'center', height: 32, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff', marginLeft: 6, marginVertical: 2 },
  actBlock: { marginLeft: 0, marginRight: 6, height: 36 },
  actT: { marginLeft: 5, fontSize: 12.5, fontWeight: '700', color: COLORS.primary },
});
