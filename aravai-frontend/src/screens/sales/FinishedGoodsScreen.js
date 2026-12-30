// Production > Finished Goods. Tabs: Stock (own products) | Need to bundle | Semiya | Asafoetida | Remaining masala.
// Every tab is the same: a few totals, a short table, and "View" for everything about one row (FgViewModal / LooseViewModal).
import React, { useCallback, useState } from 'react';
import { View, ScrollView, Pressable, StyleSheet } from 'react-native';
import { Text, Button } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import useDebounce from '../../hooks/useDebounce';
import useLayout from '../../hooks/useLayout';
import PageToolbar from '../../components/PageToolbar';
import StatCard from '../../components/StatCard';
import FilterChips from '../../components/FilterChips';
import Badge from '../../components/Badge';
import DataTable, { CellSub } from '../../components/ui/DataTable';
import OpeningStockModal from '../../components/sales/OpeningStockModal';
import { fgColumns, fgState, fgTotal, fgBalance, FgViewModal } from '../../components/sales/FgView';
import { looseColumns, looseState, LooseViewModal, SellLooseModal, kg3 } from '../../components/sales/FgLoose';
import { COLORS, money, fmt } from '../../theme';

const n = (x) => Number(x) || 0;
const sum = (list, k) => list.reduce((a, x) => a + n(typeof k === 'function' ? k(x) : x[k]), 0);
const kg = (x) => `${fmt(Math.round(n(x) * 1000) / 1000)} kg`;
const TABS = [['packed', 'Stock', 'package-variant-closed'], ['bundled', 'Need to bundle', 'package-variant'], ['semiya', 'Semiya', 'noodles'], ['asafoetida', 'Asafoetida', 'label-outline'], ['loose', 'Remaining masala', 'scale']];
const DESC = { packed: 'Packets in the godown, per pack size.', bundled: 'Packed packets that still have to be put into bags. Only bundled packets can be sold.', semiya: 'Semiya packets received from vendors.',
  asafoetida: 'Labelled Asafoetida packets.', loose: 'Masala left over after packing, in kg, and who it was given to.' };
const RANK = { danger: 0, warn: 1, info: 2, ok: 3, grey: 4 };   // what needs work comes first, empty sizes last

export default function FinishedGoodsScreen({ navigation }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const { isPhone } = useLayout();
  const canCreate = can('finished_goods', 'create');
  const [tab, setTab] = useState('packed');
  const [show, setShow] = useState('all');       // all | stock | empty
  const [search, setSearch] = useState('');
  const dSearch = useDebounce(search, 400);
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [open, setOpen] = useState(null);        // { row, startTab } in the View popup
  const [looseId, setLooseId] = useState(null);  // remaining masala in its View popup
  const [sell, setSell] = useState(null);        // remaining masala being given out
  const [opening, setOpening] = useState(false);

  // sync = first post any packing entry that is not in stock yet (packing -> finished goods), then read the stock
  const load = useCallback(async (sync = false) => {
    if (sync === true) { try { await api.post('/sales/finished-goods/sync-packing'); } catch (e) { /* the list below still loads */ } }
    try { setD((await api.get('/sales/finished-goods', { params: { search: dSearch || undefined } })).data.data); setError(''); } catch (e) { setError(errMsg(e)); }
  }, [dSearch]);
  useFocusEffect(useCallback(() => { load(true); }, [load]));
  const refresh = async () => { setRefreshing(true); await load(true); setRefreshing(false); };
  const goBundling = can('bundling', 'view') && navigation ? () => { setOpen(null); navigation.navigate('BundlingList'); } : null;

  const items = d ? d.items : [];
  const kind = (i) => (i.is_semiya ? 'semiya' : i.is_asafoetida ? 'asafoetida' : 'packed');
  const own = tab === 'packed';
  const stock = items.filter((i) => kind(i) === tab).map((i) => ({ i, r: RANK[fgState(i).tone] })).sort((a, b) => a.r - b.r).map((x) => x.i);
  const has = (i) => n(i.available) > 0;
  const rows = stock.filter((i) => (show === 'stock' ? has(i) : show === 'empty' ? !has(i) : true));
  const bundleAll = ((d && d.bundled && d.bundled.items) || []);
  const toBundle = bundleAll.filter((x) => n(x.left_pcs) > 0);
  const loose = (d && d.loose && d.loose.items) || [];
  const fgOf = (x) => items.find((i) => i.packing_rate_id === x.packing_rate_id);
  const looseRow = looseId ? loose.find((x) => x.id === looseId) || null : null;

  const stockTab = !['bundled', 'loose'].includes(tab);
  const cards = !d ? [] : stockTab ? [
    ['warehouse', '#A8670A', fmt(sum(stock, fgTotal)), 'Total stock', `packets · ${kg(sum(stock, (i) => (fgTotal(i) * n(i.weight_grams)) / 1000))}`],
    ...(own ? [['package-variant-closed', COLORS.ok, fmt(sum(stock, 'bundled_available')), 'Bundled', 'in bags, ready to sell'],
      ['package-variant', COLORS.warn, fmt(sum(stock, 'loose_pkts')), 'Unbundled', 'packed, to bundle']] : []),
    ['clipboard-list-outline', COLORS.info, fmt(sum(stock, 'order_demand')), 'Pending orders', 'packets to give'],
    ['currency-inr', COLORS.green, money(sum(stock, 'stock_value')), 'Stock value', 'at cost'],
  ] : tab === 'bundled' ? [
    ['package-variant', COLORS.warn, fmt(sum(toBundle, 'left_pcs')), 'Unbundled packets', 'need to bundle'],
    ['alert-outline', COLORS.danger, fmt(sum(items.filter((i) => kind(i) === 'packed'), (i) => fgState(i).bundle)), 'Needed for orders', 'packets, bundle these first'],
    ['package-variant-closed', COLORS.ok, fmt(sum(bundleAll, 'bags')), 'Bags made', `${fmt(sum(bundleAll, 'bundled_pcs'))} packets`],
  ] : [
    ['scale', COLORS.ok, kg3(d.loose.totals.balance_kg), 'Balance', 'left to give'],
    ['cash', COLORS.info, money(d.loose.totals.sold_amount), 'Given for', 'total amount'],
    ['cash-clock', COLORS.danger, money(d.loose.totals.pending_amount), 'Pending payment', 'pay later'],
  ];

  const header = (
    <View>
      <ScrollView horizontal={isPhone} showsHorizontalScrollIndicator={false} contentContainerStyle={!isPhone && { flex: 1 }} style={{ flexGrow: 0, marginBottom: 14 }}>
        <View style={{ flexDirection: 'row', gap: 12, flex: isPhone ? undefined : 1 }}>
          {cards.map(([icon, color, value, label, hint]) => <View key={label} style={isPhone ? { width: 172 } : { flex: 1 }}><StatCard compact={isPhone} icon={icon} color={color} value={value} label={label} hint={hint} /></View>)}
        </View>
      </ScrollView>
      {tab === 'bundled' && !!goBundling && toBundle.length > 0 && <Button mode="contained" icon="package-variant" buttonColor={COLORS.primary} onPress={goBundling} style={{ alignSelf: 'flex-start', borderRadius: 10 }}>Go to Bundling</Button>}
    </View>
  );

  const filters = stockTab && !!d ? <FilterChips value={show} onChange={setShow} options={[{ value: 'all', label: 'All', count: stock.length }, { value: 'stock', label: 'In stock', count: stock.filter(has).length }, { value: 'empty', label: 'Empty', count: stock.filter((i) => !has(i)).length }]} /> : null;

  const bundleColumns = [
    { key: 'product_name', title: 'Product & Pack Size', flex: 2, exportText: (x) => `${x.product_name} ${x.packing_size_label}`, render: (x) => (
      <View style={{ minWidth: 0 }}><Text style={s.name} numberOfLines={1}>{`${x.product_name} · ${x.packing_size_label}`}</Text><Text style={[s.sub, !x.pcs_per_bundle && { color: COLORS.warn }]}>{x.pcs_per_bundle ? `${fmt(x.pcs_per_bundle)} packets per bag` : 'Bag size not set'}</Text></View>
    ) },
    { key: 'packed_pcs', title: 'Packed Packets', flex: 1, align: 'right', mono: true, sort: (x) => n(x.packed_pcs), render: (x) => fmt(x.packed_pcs) },
    { key: 'bundled_pcs', title: 'Bundled Packets', flex: 1, align: 'right', sort: (x) => n(x.bundled_pcs), exportText: (x) => String(x.bundled_pcs), render: (x) => <CellSub align="right" text={fmt(x.bundled_pcs)} sub={n(x.bags) ? `${fmt(x.bags)} bags` : undefined} /> },
    { key: 'left_pcs', title: 'Unbundled Packets', flex: 1, align: 'right', sort: (x) => n(x.left_pcs), exportText: (x) => String(x.left_pcs), render: (x) => <CellSub align="right" text={<Text style={s.big}>{fmt(x.left_pcs)}</Text>} sub={n(x.max_bundles) ? `${fmt(x.max_bundles)} full bags` : undefined} /> },
    { key: 'order', title: 'Order Priority', width: 170, sort: (x) => (fgOf(x) ? fgState(fgOf(x)).bundle : 0), exportText: (x) => String(fgOf(x) ? fgState(fgOf(x)).bundle : 0), render: (x) => { const b = fgOf(x) ? fgState(fgOf(x)).bundle : 0; return b ? <Badge tone="warn" text={`Bundle ${fmt(b)} first`} /> : <Badge tone="grey" text="No order waiting" />; } },
    { key: 'actions', title: 'Action', export: false, width: 104, align: 'right', sort: false, render: (x) => (
      <Pressable onPress={() => viewBundle(x)} accessibilityRole="button" accessibilityLabel={`View ${x.product_name} ${x.packing_size_label}`} style={({ hovered }) => [s.view, hovered && { backgroundColor: COLORS.primarySoft, borderColor: COLORS.primary }]}>
        <MCI name="eye-outline" size={17} color={COLORS.primary} /><Text style={s.viewT}>View</Text>
      </Pressable>
    ) },
  ];
  const viewBundle = (x) => setOpen({ row: fgOf(x) || { ...x, lots: [], available: 0 }, startTab: 'bundling' });
  const common = { paginate: true, grid: true, pageScroll: true, header, barLeft: filters, loading: !d && !error, error, onRetry: load, refreshing, onRefresh: refresh };

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar icon="warehouse" title="Finished Goods" desc={DESC[tab]} search={search} onSearch={setSearch} placeholder={tab === 'loose' ? 'Search product / batch' : 'Search product'}
        actions={stockTab && canCreate ? <Button mode="outlined" icon="plus" textColor={COLORS.primary} onPress={() => setOpening(true)} style={{ marginLeft: 10, borderRadius: 10, borderColor: COLORS.border, backgroundColor: '#fff' }}>Opening stock</Button> : null}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.tabs} contentContainerStyle={{ flexGrow: 1 }}>
          {TABS.map(([k, label, icon]) => {
            const on = tab === k;
            return (
              <Pressable key={k} onPress={() => { setTab(k); setShow('all'); }} accessibilityRole="tab" accessibilityState={{ selected: on }} style={({ hovered }) => [s.tab, on && s.tabOn, hovered && !on && { backgroundColor: COLORS.surface2 }]}>
                <MCI name={icon} size={17} color={on ? COLORS.primary : COLORS.grey} />
                <Text style={[s.tabT, on && { color: COLORS.primary }]}>{label}</Text>
                {k === 'bundled' && toBundle.length > 0 && <View style={s.count}><Text style={s.countT}>{toBundle.length}</Text></View>}
              </Pressable>
            );
          })}
        </ScrollView>
      </PageToolbar>

      {stockTab ? (
        <DataTable key={tab} {...common} columns={fgColumns((row) => setOpen({ row }), own)} data={rows} keyExtractor={(i) => String(i.packing_rate_id)} noun="pack size" onRowPress={(row) => setOpen({ row })}
          emptyIcon="warehouse" emptyTitle={show === 'all' ? 'No pack sizes' : 'Nothing here'} emptyMessage={show === 'all' ? 'Add a product size in Product & MRP first.' : 'Choose All to see the others.'}
          card={(i) => { const x = fgState(i); return { title: `${i.product_name} · ${i.packing_size_label}`, subtitle: i.pcs_per_bundle ? `${fmt(i.pcs_per_bundle)} packets per bag` : 'Bag size not set', right: fmt(fgTotal(i)), rightSub: 'total stock',
            meta: [own && fgTotal(i) ? { icon: 'package-variant', text: `Bundled ${fmt(n(i.bundled_available))}  ·  Unbundled ${fmt(n(i.loose_pkts))}` } : null, n(i.order_demand) ? { icon: 'clipboard-list-outline', text: `Pending orders ${fmt(i.order_demand)}  ·  Balance ${fmt(fgBalance(i))}`, color: fgBalance(i) < 0 ? COLORS.danger : undefined } : null], badges: [<Badge key="s" tone={x.tone} text={x.text} />] }; }} />
      ) : tab === 'bundled' ? (
        <DataTable key={tab} {...common} columns={bundleColumns} data={toBundle} keyExtractor={(x) => String(x.packing_rate_id)} noun="pack size" onRowPress={viewBundle}
          emptyIcon="check-circle-outline" emptyTitle="Everything is bundled" emptyMessage="Packets come here after Packing."
          card={(x) => ({ title: `${x.product_name} · ${x.packing_size_label}`, subtitle: x.pcs_per_bundle ? `${fmt(x.pcs_per_bundle)} packets per bag` : 'Bag size not set', right: fmt(x.left_pcs), rightSub: 'unbundled',
            meta: [{ icon: 'package-variant-closed', text: `${fmt(x.bundled_pcs)} of ${fmt(x.packed_pcs)} bundled` }], badges: [fgOf(x) && fgState(fgOf(x)).bundle ? <Badge key="s" tone="warn" text={`Bundle ${fmt(fgState(fgOf(x)).bundle)} first`} /> : null] })} />
      ) : (
        <DataTable key={tab} {...common} columns={looseColumns((x) => setLooseId(x.id))} data={loose} keyExtractor={(x) => String(x.id)} noun="batch" onRowPress={(x) => setLooseId(x.id)}
          emptyIcon="scale" emptyTitle="No remaining masala" emptyMessage="Masala left after packing comes here when a batch is completed."
          card={(x) => ({ title: x.product_name, subtitle: x.batch_no, right: kg3(x.balance_kg), rightSub: 'balance', meta: [{ icon: 'account-arrow-right-outline', text: `Given ${kg3(x.sold_kg)}` }, x.pending_amount > 0 ? { icon: 'cash-clock', text: `${money(x.pending_amount)} to collect`, color: COLORS.danger } : null],
            badges: [<Badge key="s" tone={looseState(x)[0]} text={looseState(x)[1]} />] })} />
      )}

      <FgViewModal row={open ? open.row : null} startTab={open ? open.startTab : undefined} onDismiss={() => setOpen(null)} onChanged={() => load()} onBundle={goBundling} />
      <LooseViewModal row={looseRow} canEdit={canCreate} onDismiss={() => setLooseId(null)} onChanged={() => load()} onGive={(x) => { setLooseId(null); setSell(x); }} />
      <SellLooseModal row={sell} onDismiss={() => setSell(null)} onSaved={(r) => { setSell(null); load(); toast(`${kg3(r.quantity_kg)} given to ${r.given_to} for ${money(r.amount)}`); }} />
      <OpeningStockModal visible={opening} onDismiss={() => setOpening(false)} onSaved={(r) => { setOpening(false); load(); toast(`${r.quantity} packets added to stock`); }} />
    </View>
  );
}

const s = StyleSheet.create({
  tabs: { marginTop: 14, borderBottomWidth: 1, borderBottomColor: COLORS.border, flexGrow: 0 },
  tab: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 15, height: 42, borderBottomWidth: 2.5, borderBottomColor: 'transparent' },
  tabOn: { borderBottomColor: COLORS.primary },
  tabT: { marginLeft: 7, fontSize: 14, fontWeight: '700', color: COLORS.grey },
  count: { marginLeft: 7, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.warnBg },
  countT: { fontSize: 11.5, fontWeight: '800', color: COLORS.warn },
  name: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  sub: { fontSize: 12.5, fontWeight: '500', color: COLORS.grey, marginTop: 1 },
  big: { fontSize: 15, fontWeight: '800', color: COLORS.text, fontVariant: ['tabular-nums'] },
  view: { flexDirection: 'row', alignItems: 'center', height: 36, paddingHorizontal: 13, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff' },
  viewT: { marginLeft: 6, fontSize: 13.5, fontWeight: '800', color: COLORS.primary },
});
