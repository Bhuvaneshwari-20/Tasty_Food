import React, { useCallback, useEffect, useState } from 'react';
import { View, ScrollView, Pressable, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import LoadingView from '../../components/LoadingView';
import EmptyView from '../../components/EmptyView';
import Badge from '../../components/Badge';
import { DetailHeader, InfoCard, ActionBtn, Pill } from '../../components/DetailLayout';
import Block from '../../components/purchase/Block';
import LinesTable from '../../components/purchase/LinesTable';
import ReasonDialog from '../../components/purchase/ReasonDialog';
import { Figure } from '../../components/purchase/FormParts';
import ModalShell from '../../components/ModalShell';
import FormField from '../../components/FormField';
import FormRow from '../../components/FormRow';
import DateField from '../../components/DateField';
import { ErrorBox, ModalFooter } from '../../components/FormBits';
import StartBatchModal from '../../components/StartBatchModal';
import { qtyText, num, statusOf } from '../../purchase';
import { salesStatusOf, kgText } from '../../sales';
import { COLORS } from '../../theme';

const TONE_COLOR = { ok: COLORS.ok, warn: COLORS.warn, danger: COLORS.danger, green: COLORS.green, primary: COLORS.primary, grey: COLORS.grey, info: COLORS.info };
const pill = (st) => <Pill key={st.label} text={st.label} color={TONE_COLOR[st.tone]} bg={`${TONE_COLOR[st.tone]}1A`} />;

// thin progress bar with a label and value
function Progress({ label, value, percent, color }) {
  return (
    <View style={{ marginBottom: 12 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 5 }}>
        <Text style={s.sub}>{label}</Text><Text style={[s.item, { fontSize: 12.5 }]}>{value}</Text>
      </View>
      <View style={s.track}><View style={[s.fill, { width: `${Math.max(0, Math.min(100, percent))}%`, backgroundColor: color }]} /></View>
    </View>
  );
}

export default function ProductionRequestDetailScreen({ route, navigation }) {
  const { id } = route.params;
  const { can } = useAuth();
  const { toast } = useUi();
  const [q, setQ] = useState(null);
  const [error, setError] = useState('');
  const [modal, setModal] = useState(null);
  const [checking, setChecking] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = (await api.get(`/sales/production/${id}`)).data.data;
      setQ(d); setError('');
    } catch (e) { setError(errMsg(e)); }
  }, [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const close = () => setModal(null);
  const done = (msg) => { close(); load(); if (msg) toast(msg); };
  const recheck = async () => { setChecking(true); await load(); setChecking(false); toast('Stock checked again'); };

  if (error && !q) return <EmptyView error={error} onRetry={load} />;
  if (!q) return <LoadingView />;

  const st = salesStatusOf('stage', q.stage);
  const chk = q.check;
  const active = q.status === 'ACTIVE';
  const left = q.to_produce_kg;
  const canBatch = active && left > 0.0005;
  const pendingRows = chk.ingredients.filter((i) => i.procurement_status === 'SHORTAGE_PENDING');
  const canIndent = can('production_request', 'create') && active && pendingRows.length > 0;

  const STEP = {
    NO_RECIPE: { icon: 'book-alert-outline', color: COLORS.danger, title: 'Recipe quantity is missing',
      text: chk.recipe ? `Enter "kg for 1 kg of product" in the recipe for: ${chk.missing_qty.join(', ')}.` : 'This product has no recipe. Add its ingredients.',
      // opens the recipe of this product only, and comes back here when it is closed
      btn: can('recipe', chk.recipe ? 'edit' : 'create') && { icon: 'book-open-variant', label: `Open ${q.product_name} recipe`,
        onPress: () => navigation.navigate('RecipeList', { productId: q.product_id, productName: q.product_name, requestId: q.id }) } },
    SHORT: { icon: 'cart-arrow-down', color: COLORS.danger, title: `${chk.short.length} ingredient${chk.short.length > 1 ? 's' : ''} short for ${kgText(left)}`,
      text: `${pendingRows.length} without an indent. Raise an indent for them in Purchase (Indent -> PO -> GRN). A smaller batch can still be made with what is in stock.` },
    WAITING_MATERIAL: { icon: 'truck-fast-outline', color: COLORS.warn, title: 'Waiting for purchase',
      text: 'Every short material has an open indent. When the goods are received (GRN) the stock goes up - press Recheck stock.' },
    READY: { icon: 'check-circle-outline', color: COLORS.ok, title: `All ingredients for ${kgText(left)} are in stock`, text: 'Start a batch. It can be smaller than what is left; make the rest in another batch.',
      btn: can('batching', 'create') && { icon: 'scale-balance', label: 'Start Batch', onPress: () => setModal({ kind: 'batch' }) } },
    IN_PRODUCTION: { icon: 'pot-steam-outline', color: COLORS.primary, title: `Everything is batched · ${q.active_batches} batch${q.active_batches === 1 ? '' : 'es'} running`,
      text: `When packing is finished the packets go into finished goods stock.${q.packed_packets ? ` Packed so far: ${q.packed_packets} packets.` : ''}` },
    COMPLETED: { icon: 'package-variant-closed-check', color: COLORS.ok, title: q.batch_count ? `Done · ${q.packed_packets} packets (${kgText(q.packed_kg)}) packed` : 'Nothing to make, the stock is enough for this order',
      text: q.order_id ? 'The packets are in finished goods stock. Make the invoice from the order.' : 'The packets are in finished goods stock.',
      btn: q.order_id && can('sales_order', 'view') && { icon: 'receipt-text-outline', label: `Open Order ${q.order_no}`, onPress: () => navigation.navigate('SalesOrderDetail', { id: q.order_id }) } },
    CANCELLED: { icon: 'cancel', color: COLORS.grey, title: 'Cancelled', text: q.cancel_reason || '' },
  }[q.stage];

  const actions = (
    <>
      {canBatch && q.stage !== 'READY' && can('batching', 'create') && <ActionBtn outline icon="scale-balance" label="Start Batch" onPress={() => setModal({ kind: 'batch' })} />}
      {active && can('production_request', 'edit') && <ActionBtn outline icon="pencil" label="Change kg" onPress={() => setModal({ kind: 'edit' })} />}
      {active && !q.batch_count && can('production_request', 'edit') && (
        <ActionBtn outline icon="cancel" color={COLORS.danger} label="Cancel" onPress={() => setModal({ kind: 'reason', title: 'Cancel this request?', message: q.request_no, required: true, label: 'Reason', confirmText: 'Cancel request', color: COLORS.danger, icon: 'cancel', run: (t) => api.patch(`/sales/production/${id}/cancel`, { reason: t }), msg: 'Request cancelled' })} />
      )}
    </>
  );

  const cols = [
    { key: 'material_name', label: 'Ingredient', flex: 1.5, width: 150, render: (i) => <View><Text style={s.item}>{i.material_name}</Text><Text style={s.sub}>{i.has_qty ? `${i.per_kg} kg per kg` : 'qty per kg not set'}</Text></View> },
    { key: 'required', label: 'Needed', flex: 0.9, width: 95, align: 'right', bold: true, render: (i) => (i.has_qty ? qtyText(i.required, i.unit) : '-') },
    { key: 'in_stock', label: 'In stock', flex: 0.9, width: 95, align: 'right', render: (i) => qtyText(i.in_stock, i.unit) },
    { key: 'short', label: 'Short', flex: 0.9, width: 95, align: 'right', bold: true, render: (i) => (i.short > 0 ? qtyText(i.short, i.unit) : 'OK'), color: (i) => (i.short > 0 ? COLORS.danger : COLORS.ok) },
    { key: 'proc', label: 'Purchase', flex: 1.6, width: 170, render: (i) => {
      const ps = salesStatusOf('procurement', i.procurement_status);
      return (
        <View style={{ minWidth: 0 }}>
          <Badge tone={ps.tone} text={ps.label} />
          {!!i.indent && <Text style={[s.sub, { marginTop: 3 }]} numberOfLines={2}>{`${i.indent.indent_no} · ${statusOf('indent', i.indent.status).label} · ordered ${qtyText(i.indent.ordered_qty)} · received ${qtyText(i.indent.received_qty)} of ${qtyText(i.indent.indented_qty, i.unit)}`}</Text>}
        </View>
      );
    } },
  ].filter(Boolean);

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        <DetailHeader color={COLORS.primary} tile={<MCI name="pot-steam-outline" size={30} color={COLORS.primary} />}
          title={q.request_no} subtitle={`${q.product_name} · ${kgText(q.planned_kg)}${q.order_no ? ` · Order ${q.order_no} (${q.customer_name})` : ' · direct, for stock'}`}
          pills={<>{pill(q.order_id ? { label: 'Sales order', tone: 'info' } : { label: 'Direct', tone: 'warn' })}{pill(st)}{q.active_batches > 0 && q.stage !== 'IN_PRODUCTION' && pill({ label: `${q.active_batches} batch running`, tone: 'primary' })}</>} actions={actions} />

        {!!STEP && (
          <Block title="NEXT STEP">
            <View style={[s.next, { borderColor: `${STEP.color}55`, backgroundColor: `${STEP.color}0F` }]}>
              <MCI name={STEP.icon} size={28} color={STEP.color} />
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={[s.nextTitle, { color: STEP.color }]}>{STEP.title}</Text>
                {!!STEP.text && <Text style={s.sub}>{STEP.text}</Text>}
              </View>
            </View>
            {!!STEP.btn && <View style={{ flexDirection: 'row', marginTop: 10 }}><ActionBtn icon={STEP.btn.icon} label={STEP.btn.label} color={STEP.color} onPress={STEP.btn.onPress} /></View>}
          </Block>
        )}

        <Block title="PROGRESS">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4, marginBottom: 10 }}>
            <Figure label="To make" value={kgText(q.planned_kg)} />
            <Figure label="In batches" value={kgText(q.batched_kg)} color={COLORS.primary} />
            <Figure label="Packed" value={`${q.packed_packets} pkt`} color={COLORS.ok} />
            <Figure label="Still to batch" value={kgText(left)} color={left > 0 ? COLORS.warn : COLORS.ok} />
            <Figure label="Needed by" value={q.required_by || '-'} />
          </View>
          <Progress label="Put into batches" value={`${kgText(q.batched_kg)} of ${kgText(q.planned_kg)}`} percent={q.batched_percent} color={COLORS.primary} />
          <Progress label="Packed" value={`${kgText(q.packed_kg)} · ${q.packed_packets} packets`} percent={q.progress_percent} color={COLORS.ok} />
          {q.batches.map((b) => {
            const bs = b.status === 'COMPLETED' ? 'ok' : b.status === 'CANCELLED' ? 'grey' : 'primary';
            return (
              <Pressable key={b.batch_id} onPress={() => can('batching', 'view') && navigation.navigate('BatchDetail', { id: b.batch_id })} style={({ hovered }) => [s.row, hovered && { backgroundColor: COLORS.bg }]}>
                <MCI name="layers-outline" size={20} color={TONE_COLOR[bs]} />
                <View style={{ flex: 1, marginLeft: 10, minWidth: 0 }}>
                  <Text style={s.item}>{`${b.batch_no} · ${b.production_date}`}</Text>
                  <Text style={s.sub}>{`${kgText(b.planned_kg)} for this request · packed ${kgText(b.packed_kg)} (${b.packed_packets} pkt) · ${String(b.stage || '').toLowerCase()}`}</Text>
                </View>
                <Badge tone={bs} text={String(b.status).replace(/_/g, ' ').toLowerCase()} />
              </Pressable>
            );
          })}
          {!q.batches.length && <Text style={s.sub}>No batch yet.</Text>}
        </Block>

        {active && left > 0.0005 && (
          <Block title={`INGREDIENTS FOR ${kgText(left).toUpperCase()} ${chk.recipe ? `(RECIPE ${chk.recipe.recipe_no})` : ''}`}
            right={<ActionBtn outline icon="refresh" label={checking ? 'Checking...' : 'Recheck stock'} onPress={recheck} />}>
            {!chk.ingredients.length ? <Text style={s.sub}>No recipe for this product.</Text> : <LinesTable columns={cols} rows={chk.ingredients} />}
            {canIndent && (
              <View style={{ flexDirection: 'row', marginTop: 12 }}>
                <ActionBtn icon="clipboard-plus-outline" color={COLORS.primary} label="Raise indent" 
                  onPress={() => navigation.navigate('IndentList', { productionId: q.id, materialIds: pendingRows.map((i) => i.material_id).join(',') })} />
              </View>
            )}
          </Block>
        )}

        {q.indents.length > 0 && (
          <Block title={`PURCHASE INDENTS (${q.indents.length})`}>
            {q.indents.map((ind) => (
              <View key={ind.id} style={{ marginBottom: 8 }}>
                <Pressable onPress={() => can('indent', 'view') && navigation.navigate('IndentDetail', { id: ind.id })} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                  <MCI name="clipboard-text-outline" size={18} color={COLORS.primary} />
                  <Text style={[s.item, { marginLeft: 8, color: COLORS.primary }]}>{ind.indent_no}</Text>
                  <View style={{ marginLeft: 8 }}><Badge tone={statusOf('indent', ind.status).tone} text={statusOf('indent', ind.status).label} /></View>
                </Pressable>
                {ind.lines.map((l, k) => (
                  <View key={k} style={s.row}>
                    <MCI name="package-variant" size={18} color={COLORS.grey} />
                    <Text style={[s.item, { flex: 1, marginLeft: 10 }]}>{l.material_description}</Text>
                    <Text style={s.sub}>{`indented ${qtyText(l.required_qty, l.unit)} · ordered ${qtyText(l.ordered_qty)} · received ${qtyText(l.received_qty)}`}</Text>
                  </View>
                ))}
              </View>
            ))}
          </Block>
        )}

        <InfoCard title="DETAILS" rows={[
          { label: 'Made for', value: q.order_no ? `Sales order ${q.order_no} · ${q.customer_name}` : 'Direct (for stock)' },
          { label: 'Batches', value: q.batch_count ? `${q.batch_count} (${q.active_batches} running, ${q.completed_batches} completed)` : null },
          { label: 'Remarks', value: q.remarks },
          { label: 'Created by', value: `${q.created_by_name} · ${String(q.created_at).slice(0, 16)}` },
        ]} />
        {!!q.order_id && (
          <View style={{ alignItems: 'center', marginBottom: 12 }}>
            <Pressable onPress={() => navigation.navigate('SalesOrderDetail', { id: q.order_id })} style={s.link}>
              <MCI name="receipt-text-outline" size={16} color={COLORS.primary} /><Text style={s.linkText}>Open order {q.order_no}</Text>
            </Pressable>
          </View>
        )}
      </ScrollView>

      <EditKgModal visible={modal?.kind === 'edit'} req={q} onDismiss={close} onSaved={() => done('Saved')} />
      <StartBatchModal visible={modal?.kind === 'batch'} onDismiss={close}
        preset={modal?.kind === 'batch' ? { productId: q.product_id, requestId: q.id, requestNo: q.request_no, plannedKg: left,
          required: Object.fromEntries(chk.ingredients.map((i) => [i.material_id, Math.round(i.per_kg * left * 1000) / 1000])) } : null}
        onSaved={(b) => done(`Batch ${b.batch_no} started for ${q.request_no}`)} />
      <ReasonDialog visible={modal?.kind === 'reason'} title={modal?.title} message={modal?.message} label={modal?.label} required={modal?.required}
        confirmText={modal?.confirmText} color={modal?.color} icon={modal?.icon} onDismiss={close}
        onConfirm={async (t) => { await modal.run(t); done(modal.msg); }} />
    </View>
  );
}

function EditKgModal({ visible, req, onDismiss, onSaved }) {
  const [kg, setKg] = useState('');
  const [by, setBy] = useState('');
  const [remarks, setRemarks] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { if (visible && req) { setKg(String(req.planned_kg)); setBy(req.required_by || ''); setRemarks(req.remarks || ''); setErr(''); setSaving(false); } }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    if (!(num(kg) > 0)) { setErr('Enter kg to make'); return; }
    if (req.batched_kg && num(kg) < req.batched_kg) { setErr(`${req.batched_kg} kg is already in batches`); return; }
    setSaving(true); setErr('');
    try { await api.put(`/sales/production/${req.id}`, { planned_kg: kg, required_by: by || undefined, remarks }); setSaving(false); onSaved && onSaved(); }
    catch (x) { setErr(errMsg(x)); setSaving(false); }
  };
  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="pencil" maxWidth={480} title="Change Quantity" subtitle={req?.request_no}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} />}>
      <View>
        <FormRow>
          <FormField label="Kg to make *" numeric value={kg} onChangeText={setKg} hint={req?.batched_kg ? `At least ${req.batched_kg} kg (already in batches)` : undefined} />
          <DateField label="Needed by" value={by} onChangeText={setBy} />
        </FormRow>
        <FormField label="Remarks" value={remarks} onChangeText={setRemarks} maxLength={255} />
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}

const s = StyleSheet.create({
  item: { fontSize: 13.5, fontWeight: '800', color: COLORS.text },
  sub: { fontSize: 12, color: COLORS.grey, fontWeight: '600', marginTop: 1 },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', paddingVertical: 10, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  next: { flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderRadius: 16, padding: 14 },
  nextTitle: { fontSize: 15, fontWeight: '800' },
  link: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, backgroundColor: COLORS.primarySoft },
  linkText: { color: COLORS.primary, fontWeight: '800', marginLeft: 6 },
  track: { height: 8, borderRadius: 4, backgroundColor: COLORS.greyBg, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
});
