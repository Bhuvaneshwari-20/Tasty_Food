import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import LinesTable from '../purchase/LinesTable';
import { n, pendingOf } from '../../stall';
import { COLORS, fmt, money } from '../../theme';

// Product-wise quantities of one stall: issued / sold / returned / still at the stall / price / sales amount.
// items: stall.items  [{ id, product_name, packing_size_label, batch_no, issued, sold, returned, pending, selling_price, sales_amount }]
export default function StallProductSummary({ items = [], empty = 'Nothing issued to this stall yet' }) {
  const sum = (f) => items.reduce((a, it) => a + f(it), 0);
  const amountOf = (it) => (it.sales_amount !== undefined && it.sales_amount !== null ? n(it.sales_amount) : n(it.sold) * n(it.selling_price));

  const columns = [
    { key: 'product', label: 'Product', flex: 2, render: (it) => (
      <View>
        <Text style={s.item}>{`${it.product_name}${it.packing_size_label ? ` · ${it.packing_size_label}` : ''}`}</Text>
        {!!it.batch_no && <Text style={s.sub}>{`Batch ${it.batch_no}`}</Text>}
      </View>
    ) },
    { key: 'issued', label: 'Issued', flex: 0.8, align: 'right', render: (it) => fmt(it.issued) },
    { key: 'sold', label: 'Sold', flex: 0.8, align: 'right', render: (it) => fmt(it.sold), color: () => COLORS.green },
    { key: 'returned', label: 'Returned', flex: 0.9, align: 'right', render: (it) => fmt(it.returned) },
    { key: 'pending', label: 'At stall', flex: 0.9, align: 'right', bold: true, render: (it) => fmt(pendingOf(it)), color: (it) => (pendingOf(it) > 0 ? COLORS.warn : COLORS.textSoft) },
    { key: 'selling_price', label: 'Price / pkt', flex: 1, align: 'right', render: (it) => money(it.selling_price) },
    { key: 'sales_amount', label: 'Sales amount', flex: 1.1, align: 'right', bold: true, render: (it) => money(amountOf(it)) },
  ];

  const footer = !!items.length && (
    <View style={s.foot}>
      <Text style={s.footL}>{`Total · ${items.length} item${items.length === 1 ? '' : 's'}`}</Text>
      <Text style={s.footV}>{`Issued ${fmt(sum((i) => n(i.issued)))} · Sold ${fmt(sum((i) => n(i.sold)))} · Returned ${fmt(sum((i) => n(i.returned)))} · At stall ${fmt(sum(pendingOf))} · ${money(sum(amountOf))}`}</Text>
    </View>
  );

  return <LinesTable columns={columns} rows={items} empty={empty} footer={footer} />;
}

const s = StyleSheet.create({
  item: { fontSize: 13.5, fontWeight: '800', color: COLORS.text },
  sub: { fontSize: 12, color: COLORS.grey, fontWeight: '600', marginTop: 1 },
  foot: { padding: 12, borderTopWidth: 1, borderTopColor: COLORS.border, backgroundColor: COLORS.surface2 },
  footL: { fontSize: 11.5, fontWeight: '700', color: COLORS.grey, letterSpacing: 0.5, textTransform: 'uppercase' },
  footV: { fontSize: 13, fontWeight: '700', color: COLORS.text, marginTop: 3, fontVariant: ['tabular-nums'] },
});
