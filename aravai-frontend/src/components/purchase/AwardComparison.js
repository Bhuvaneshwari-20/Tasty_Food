import React, { useEffect, useMemo, useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import Badge from '../Badge';
import LinesTable from './LinesTable';
import { EmailChip } from './QuotationExtras';
import { SmallBtn } from './FormParts';
import { statusOf, qtyText } from '../../purchase';
import { COLORS, FONT, money } from '../../theme';

// Quotation comparison of an indent with the award (each item -> one vendor).
//   cmp        = GET /purchase/indents/:id/comparison
//   canAward   = user may approve quotations and the indent is open
//   onAward(awards, summary) -> asks for confirmation and saves (parent)
//   onAction(kind, quotation): 'view' | 'reject' | 'edit' | 'po' | 'email' | 'select'
//   can(module, action) from AuthContext;  open = indent can still be ordered
export default function AwardComparison({ cmp, canAward, onAward, onAction, can, open }) {
  const quotes = cmp.quotations;
  const byId = useMemo(() => new Map(quotes.map((q) => [q.id, q])), [quotes]);
  const rows = useMemo(() => cmp.rows.filter((r) => r.offers.length), [cmp]);
  const lineCount = cmp.indent.line_count;

  // starting selection: the saved award, else the cheapest open offer
  const initial = useMemo(() => {
    const m = {};
    rows.forEach((r) => {
      const pick = r.chosen_quotation_id && byId.get(r.chosen_quotation_id)?.awardable ? r.chosen_quotation_id : r.best_quotation_id;
      if (pick) m[r.indent_detail_id] = pick;
    });
    return m;
  }, [rows, byId]);
  const [sel, setSel] = useState(initial);
  useEffect(() => { setSel(initial); }, [initial]);

  const offerOf = (r, qid) => r.offers.find((o) => o.quotation_id === qid);
  const pickVendor = (q) => {
    if (!canAward || !q.awardable) return;
    setSel((cur) => {
      const n = { ...cur };
      rows.forEach((r) => { const o = offerOf(r, q.id); if (o && o.awardable) n[r.indent_detail_id] = q.id; });
      return n;
    });
  };

  // selection total: chosen offers + each chosen vendor's other charges once
  const used = new Set(Object.values(sel));
  const selTotal = rows.reduce((s, r) => { const o = offerOf(r, sel[r.indent_detail_id]); return s + (o ? o.line_total : 0); }, 0)
    + [...used].reduce((s, qid) => s + (byId.get(qid)?.additional_charges || 0), 0);
  const awardable = rows.filter((r) => r.offers.some((o) => o.awardable));
  const missing = awardable.filter((r) => !sel[r.indent_detail_id]);
  const changed = awardable.some((r) => sel[r.indent_detail_id] !== r.chosen_quotation_id) || quotes.some((q) => q.status === 'SUBMITTED');

  const cols = [
    { key: 'item', label: 'Item', flex: 2.2, width: 160, render: (r) => (
      <View>
        <Text style={s.item}>{r.item}</Text>
        <Text style={s.sub}>{qtyText(r.required_qty, r.unit)}{r.saving_vs_highest > 0 ? ` · save ${money(r.saving_vs_highest)}` : ''}</Text>
      </View>
    ) },
    ...quotes.map((q) => ({ key: `q${q.id}`, label: q.vendor_name, flex: 1.5, width: 140, align: 'right', render: (r) => {
      const o = offerOf(r, q.id);
      if (!o) return <Text style={s.none}>not quoted</Text>;
      const on = sel[r.indent_detail_id] === q.id;
      const pickable = canAward && o.awardable;
      const body = (
        <View style={[s.cell, on && s.cellOn, !o.awardable && { opacity: 0.5 }]}>
          {pickable && <MCI name={on ? 'radiobox-marked' : 'radiobox-blank'} size={18} color={on ? COLORS.green : COLORS.greyLight} style={{ marginRight: 6 }} />}
          <View style={{ alignItems: 'flex-end', flexShrink: 1 }}>
            <Text style={[s.rate, o.is_best && { color: COLORS.ok }]}>{money(o.net_rate)}</Text>
            <Text style={s.sub} numberOfLines={1}>{`${money(o.rate)}${o.disc_percent ? ` -${o.disc_percent}%` : ''} +${o.gst_percent}%`}</Text>
            {(o.is_best || o.is_chosen) && (
              <Text style={[s.tag, { color: o.is_chosen ? COLORS.green : COLORS.ok }]}>{[o.is_best && 'Lowest', o.is_chosen && 'Awarded'].filter(Boolean).join(' · ')}</Text>
            )}
          </View>
        </View>
      );
      if (!pickable) return body;
      return (
        <Pressable onPress={() => setSel((cur) => ({ ...cur, [r.indent_detail_id]: q.id }))} accessibilityRole="radio" accessibilityState={{ checked: on }}
          accessibilityLabel={`${r.item} from ${q.vendor_name}`}>{body}</Pressable>
      );
    } })),
  ];

  const save = () => {
    const awards = awardable.map((r) => ({ indent_detail_id: r.indent_detail_id, quotation_id: sel[r.indent_detail_id] }));
    const vendors = [...new Set(awards.map((a) => byId.get(a.quotation_id)?.vendor_name))];
    const losers = quotes.filter((q) => q.awardable && !used.has(q.id)).map((q) => q.vendor_name);
    onAward(awards, { total: selTotal, vendors, losers });
  };

  return (
    <View>
      <View style={s.quotes}>
        {quotes.map((q) => {
          const qs = statusOf('quotation', q.status);
          const picked = used.has(q.id);
          const card = (
            <View style={[s.quote, q.chosen_count > 0 && { borderColor: COLORS.ok, backgroundColor: COLORS.okBg }, picked && canAward && { borderColor: COLORS.green, borderWidth: 2 }, !q.awardable && { opacity: 0.75 }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={s.qVendor} numberOfLines={1}>{q.vendor_name}</Text>
                <Badge tone={qs.tone} text={qs.label} />
              </View>
              <View style={s.pills}>
                {q.recommended && <Badge tone="accent" dot={false} text="Recommended" />}
                {q.chosen_count > 0 && <Badge tone="green" dot={false} text={`Awarded ${q.chosen_count} item${q.chosen_count > 1 ? 's' : ''}`} />}
                {q.revision > 1 && <Badge tone="info" dot={false} text={`rev ${q.revision}`} />}
                <EmailChip doc={q} />
              </View>
              <Text style={s.qTotal}>{money(q.net_total)}</Text>
              {rows.map((r) => { const o = offerOf(r, q.id); return o ? (
  <View key={r.indent_detail_id} style={s.qLine}>
    <Text style={s.qItem} numberOfLines={1}>{r.item}</Text>
    <Text style={s.qAmt}>{`${money(o.net_rate)}/unit · ${money(o.line_total)}`}</Text>
  </View>) : null; })}
              <Text style={s.sub}>{`Quoted ${q.items_quoted} of ${lineCount}${q.complete ? ' (all items)' : ''} · best price on ${q.best_count} item${q.best_count === 1 ? '' : 's'}`}</Text>
              <Text style={[s.sub, { marginTop: 2 }]}>{[q.quotation_no, q.valid_until && `valid till ${q.valid_until}`, q.delivery_days != null ? `${q.delivery_days} days` : q.delivery_period, q.payment_terms].filter(Boolean).join(' · ')}</Text>
              {q.status === 'REJECTED' && !!q.approval_remarks && <Text style={[s.sub, { color: COLORS.danger, marginTop: 4 }]} numberOfLines={2}>{q.approval_remarks}</Text>}
              {canAward && q.awardable && <Text style={[s.hint, { marginTop: 6 }]}>Tap the card to pick this vendor for all its items</Text>}
            </View>
          );
          return (
            <View key={q.id} style={s.quoteWrap}>
              {canAward && q.awardable ? <Pressable onPress={() => pickVendor(q)} accessibilityRole="button" accessibilityLabel={`Pick ${q.vendor_name} for all its items`}>{card}</Pressable> : card}
              <View style={s.qBtns}>
                <SmallBtn icon="eye-outline" label="View" color={COLORS.textSoft} onPress={() => onAction('view', q)} />
                {q.status === 'SUBMITTED' && can('quotation', 'approve') && <SmallBtn icon="close" color={COLORS.danger} label="Reject" onPress={() => onAction('reject', q)} />}
                {q.status === 'SUBMITTED' && can('quotation', 'edit') && <SmallBtn icon="pencil" label="Edit" onPress={() => onAction('edit', q)} />}
                {q.status === 'REJECTED' && open && can('quotation', 'edit') && <SmallBtn icon="send" label="Edit & resend" onPress={() => onAction('edit', q)} />}
                {q.status === 'APPROVED' && can('quotation', 'approve') && <SmallBtn icon="email-outline" color={COLORS.info} label={q.email_status ? 'Resend email' : 'Send email'} onPress={() => onAction('email', q)} />}
                {q.status === 'APPROVED' && open && can('purchase_order', 'create') && <SmallBtn icon="cart-outline" color={COLORS.green} label="Create PO" onPress={() => onAction('po', q)} />}
              </View>
            </View>
          );
        })}
      </View>

      <Text style={[s.hint, { marginTop: 10, marginBottom: 8 }]}>Net rate per unit incl. GST. Lowest open offer in green{canAward ? '; pick one vendor per item' : ''}.</Text>
      <LinesTable columns={cols} rows={rows} />

      <View style={s.foot}>
        <View style={s.figs}>
          <Fig label={canAward ? 'Your selection' : 'Awarded'} value={money(selTotal)} sub={`${used.size} vendor${used.size === 1 ? '' : 's'}, charges once each`} />
          <Fig label="Best split" value={money(cmp.split_total)} sub={`${cmp.split_vendors} vendor${cmp.split_vendors === 1 ? '' : 's'}`} />
          {cmp.split_saving != null && <Fig label="Split saves" value={money(cmp.split_saving)} sub="vs cheapest full quotation" color={cmp.split_saving > 0 ? COLORS.ok : COLORS.grey} />}
        </View>
        {canAward && (
          <Pressable onPress={save} disabled={!!missing.length || !changed} accessibilityRole="button"
            style={({ hovered }) => [s.award, (missing.length || !changed) && { opacity: 0.45 }, hovered && !missing.length && changed && { backgroundColor: COLORS.ok }]}>
            <MCI name="check-decagram" size={18} color={COLORS.surface} />
            <Text style={s.awardText}>{missing.length ? `Pick a vendor for ${missing.length} item${missing.length > 1 ? 's' : ''}` : changed ? 'Approve selection' : 'Award saved'}</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

function Fig({ label, value, sub, color }) {
  return (
    <View style={s.fig}>
      <Text style={s.figLabel}>{label}</Text>
      <Text style={[s.figValue, color && { color }]} numberOfLines={1}>{value}</Text>
      {!!sub && <Text style={s.sub} numberOfLines={1}>{sub}</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  item: { fontSize: 13.5, fontWeight: '700', color: COLORS.text },
  sub: { fontSize: 12, color: COLORS.grey, fontWeight: '500', marginTop: 1 },
  none: { fontSize: 12, color: COLORS.greyLight, fontStyle: 'italic', textAlign: 'right' },
  rate: { fontSize: 14, fontWeight: '700', color: COLORS.text, fontVariant: ['tabular-nums'] },
  tag: { fontSize: 11, fontWeight: '800', marginTop: 1 },
  hint: { fontSize: 12.5, color: COLORS.grey, fontWeight: '500' },
  cell: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', paddingVertical: 4, paddingHorizontal: 6, borderRadius: 8, borderWidth: 1, borderColor: 'transparent' },
  cellOn: { backgroundColor: COLORS.greenBg, borderColor: COLORS.green },
  quotes: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -5 },
  quoteWrap: { flexGrow: 1, flexBasis: 250, margin: 5 },
  quote: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, padding: 14, backgroundColor: COLORS.surface },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  qVendor: { fontSize: 14.5, fontWeight: '700', color: COLORS.text, flex: 1, marginRight: 8 },
  qTotal: { fontFamily: FONT.display, fontSize: 20, fontWeight: '800', color: COLORS.text, marginTop: 6, fontVariant: ['tabular-nums'] },
  qBtns: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 4 },
  foot: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: COLORS.line },
  figs: { flexDirection: 'row', flexWrap: 'wrap', flexGrow: 1, marginHorizontal: -4 },
  fig: { flexGrow: 1, flexBasis: 140, backgroundColor: COLORS.surface2, borderWidth: 1, borderColor: COLORS.line, borderRadius: 12, padding: 10, margin: 4 },
  figLabel: { fontSize: 11, fontWeight: '700', color: COLORS.grey, letterSpacing: 0.5, textTransform: 'uppercase' },
  figValue: { fontFamily: FONT.display, fontSize: 17, fontWeight: '800', color: COLORS.text, marginTop: 3, fontVariant: ['tabular-nums'] },
  award: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: 44, borderRadius: 10, paddingHorizontal: 18, backgroundColor: COLORS.green, marginTop: 8, marginLeft: 4 },
  awardText: { color: COLORS.surface, fontWeight: '800', marginLeft: 8, fontSize: 14 },
    qLine: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  qItem: { fontSize: 12.5, fontWeight: '600', color: COLORS.textSoft, flex: 1, marginRight: 8 },
  qAmt: { fontSize: 12.5, fontWeight: '700', color: COLORS.text, fontVariant: ['tabular-nums'] },
});
