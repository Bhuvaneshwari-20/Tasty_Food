import React from 'react';
import { View, ScrollView, Pressable } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import useLayout from '../../hooks/useLayout';
import StatCard from '../StatCard';
import Badge from '../Badge';
import PageToolbar from '../PageToolbar';
import DataTable, { CellMain, CellSub } from '../ui/DataTable';
import { useJwList, useSearch } from '../../jobwork';
import { COLORS, colorFor, fmt } from '../../theme';

// [[icon, color, value, label], ...] as a row of KPI tiles (same look as the Finished Goods screen)
export function KpiRow({ cards }) {
  const { isPhone } = useLayout();
  if (!cards || !cards.length) return null;
  return (
    <ScrollView horizontal={isPhone} showsHorizontalScrollIndicator={false} contentContainerStyle={!isPhone && { flex: 1 }} style={{ marginTop: isPhone ? 10 : 18, flexGrow: 0 }}>
      <View style={{ flexDirection: 'row', flex: isPhone ? undefined : 1 }}>
        {cards.map(([icon, color, value, label], i) => (
          <View key={label} style={[isPhone ? { width: 160 } : { flex: 1 }, i > 0 && { marginLeft: 12 }]}>
            <StatCard compact={isPhone} icon={icon} color={color} value={value} label={label} />
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

// Small outlined action button used inside table rows
export function ActBtn({ icon, label, onPress, disabled }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label}
      style={({ hovered }) => [{ flexDirection: 'row', alignItems: 'center', height: 32, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff', opacity: disabled ? 0.5 : 1 },
        hovered && !disabled && { borderColor: COLORS.primary, backgroundColor: COLORS.primarySoft }]}>
      <MCI name={icon} size={15} color={COLORS.primary} />
      <Text style={{ marginLeft: 5, fontSize: 12.5, fontWeight: '700', color: COLORS.primary }}>{label}</Text>
    </Pressable>
  );
}

export const Note = ({ text, tone = 'info' }) => (!text ? null : (
  <View style={{ flexDirection: 'row', alignItems: 'flex-start', backgroundColor: tone === 'warn' ? COLORS.warnBg : COLORS.infoBg, borderRadius: 10, padding: 10, marginTop: 12 }}>
    <MCI name="information-outline" size={16} color={tone === 'warn' ? COLORS.warn : COLORS.info} style={{ marginTop: 1 }} />
    <Text style={{ flex: 1, marginLeft: 8, color: tone === 'warn' ? COLORS.warn : COLORS.info, fontSize: 13, fontWeight: '600', lineHeight: 18 }}>{text}</Text>
  </View>
));

// Finished Goods of ONE process (Semiya or Asafoetida). Stock lives in the common Finished Goods ledger by pack size,
// so Sales, Dispatch, Sales Return and the stall screens read the very same numbers.
//   props.path    : '/job-work/semiya/finished-goods' | '/job-work/asafoetida/finished-goods'
//   props.extra   : [{ key, title, field, tone }] extra columns (e.g. pending label / rejected for Asafoetida)
export function ProcessFgTab({ path, title, receivedTitle, intro, extra = [], extraCards = [], link }) {
  const nav = useNavigation();
  const { data, loading, err, reload } = useJwList(path);
  const { search, setSearch, shown } = useSearch(data.items || [], (r) => `${r.product_name} ${r.packing_size_label}`);
  const items = data.items || [];
  const sum = (f) => items.reduce((a, i) => a + (Number(i[f]) || 0), 0);
  const state = (it) => (Number(it.available) > 0 ? <Badge tone="ok" text="In stock" /> : <Badge tone="grey" text="Empty" />);

  const columns = [
    { key: 'product_name', title: 'Product · pack', flex: 2.4, render: (it) => (
      <CellMain title={`${it.product_name} · ${it.packing_size_label}`} letter={String(it.product_name || '?').trim().charAt(0).toUpperCase()} color={colorFor(it.product_name || '')} />
    ) },
    { key: 'received', title: receivedTitle, flex: 1, align: 'right', mono: true, sort: (it) => Number(it.received) || 0, render: (it) => fmt(it.received) },
    ...extra.map((x) => ({ key: x.key, title: x.title, flex: 1, align: 'right', mono: true, sort: (it) => Number(it[x.field]) || 0, render: (it) => fmt(it[x.field]),
      color: (it) => (Number(it[x.field]) > 0 ? COLORS[x.tone] || COLORS.text : COLORS.textSoft) })),
    { key: 'sold', title: 'Sold / dispatched', flex: 1.1, align: 'right', mono: true, sort: (it) => Number(it.sold) || 0, render: (it) => fmt(it.sold) },
    { key: 'available', title: 'Available', flex: 1.2, align: 'right', sort: (it) => Number(it.available) || 0, render: (it) => <CellSub align="right" text={`${fmt(it.available)} pkts`} sub={it.available_kg !== undefined ? `${fmt(it.available_kg)} kg` : undefined} /> },
    { key: 'state', title: 'Status', flex: 1, sort: false, render: state },
  ];

  return (
    <View style={{ flex: 1 }}>
      <PageToolbar icon="warehouse" title={title} desc={intro} search={search} onSearch={setSearch} placeholder="Search product / pack"
        actions={<View style={{ marginRight: 10 }}><ActBtn icon="open-in-new" label="Open Finished Goods" onPress={() => nav.navigate('FinishedGoods')} /></View>}
        addLabel="Link Material" onAdd={link}>
        <KpiRow cards={[
          ['warehouse', COLORS.green, fmt(sum('available')), 'Available packets'],
          ['package-variant-closed-plus', COLORS.info, fmt(sum('received')), receivedTitle],
          ...extraCards.map((c) => [c.icon, COLORS[c.tone] || COLORS.warn, fmt(sum(c.field)), c.label]),
          ['cart-arrow-up', '#A8670A', fmt(sum('sold')), 'Sold / dispatched'],
        ]} />
      </PageToolbar>
      <DataTable columns={columns} data={shown} keyExtractor={(it) => String(it.packing_rate_id)} noun="pack size" loading={loading} error={err} onRetry={reload}
        emptyIcon="warehouse" emptyTitle={search ? 'No match' : 'No stock yet'} emptyMessage={search ? 'Try another name.' : 'Stock appears here after goods are accepted into Finished Goods.'}
        card={(it) => ({
          letter: String(it.product_name || '?').trim().charAt(0).toUpperCase(), color: colorFor(it.product_name || ''),
          title: `${it.product_name} · ${it.packing_size_label}`, right: `${fmt(it.available)} pkts`, rightSub: 'available',
          meta: [
            { icon: 'package-variant-closed-plus', text: `${receivedTitle} ${fmt(it.received)}  ·  Sold ${fmt(it.sold)}` },
            ...extra.filter((x) => Number(it[x.field]) > 0).map((x) => ({ icon: 'alert-circle-outline', text: `${x.title} ${fmt(it[x.field])}`, color: COLORS[x.tone] })),
          ],
          badges: [state(it)],
        })} />
    </View>
  );
}
