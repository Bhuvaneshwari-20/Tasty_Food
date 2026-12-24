import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, FlatList, RefreshControl, Image, Pressable, StyleSheet } from 'react-native';
import { Text, ActivityIndicator, Button } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import PageToolbar from '../../components/PageToolbar';
import FilterChips from '../../components/FilterChips';
import SelectField from '../../components/SelectField';
import FormField from '../../components/FormField';
import FormRow from '../../components/FormRow';
import ModalShell from '../../components/ModalShell';
import EmptyView from '../../components/EmptyView';
import { ErrorBox } from '../../components/FormBits';
import DataTable, { CellSub } from '../../components/ui/DataTable';
import usePagedList from '../../hooks/usePagedList';
import useDebounce from '../../hooks/useDebounce';
import useOptions from '../../hooks/useOptions';
import { W_STATUS_OPTIONS, wStatus, fmtW, imageUri, DATE_RE } from '../../weighing';
import { COLORS, VIEW } from '../../theme';

const when = (v) => (v ? String(v).replace('T', ' ').slice(0, 16) : '-');
const ALL = { value: null, label: 'All' };
const blank = { machine_id: null, operator_id: null, item: null, batch_no: '', from: '', to: '', status: '' };

const Line = ({ k, v, bold }) => (
  <View style={d.line}><Text style={d.k}>{k}</Text><Text style={[d.v, bold && { fontWeight: '900' }]}>{v || '-'}</Text></View>
);

// Detail + review of one transaction: big photo, values, audit trail, admin actions.
function DetailModal({ id, onDismiss, onChanged }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const [t, setT] = useState(null);
  const [error, setError] = useState('');
  const [mode, setMode] = useState('view'); // view | manual | reject
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [big, setBig] = useState(false);

  const load = useCallback(async () => {
    try { setT((await api.get(`/weighing/transactions/${id}`)).data.data); setError(''); } catch (e) { setError(errMsg(e)); }
  }, [id]);
  useEffect(() => { setT(null); setMode('view'); setErr(''); setBig(false); if (id) load(); }, [id, load]);

  const run = async (fn, okMsg) => {
    if (busy) return;
    setBusy(true); setErr('');
    try { await fn(); await load(); setMode('view'); setReason(''); toast(okMsg); onChanged(); } catch (e) { setErr(errMsg(e)); }
    setBusy(false);
  };

  const manual = () => {
    const e = {};
    if (reason.trim().length < 5) e.reason = 'Give a reason (at least 5 characters)';
    setErrors(e);
    if (Object.keys(e).length) return;
    run(() => api.post(`/weighing/transactions/${id}/manual-verify`, { reason: reason.trim() }), 'Manual verification saved');
  };
  const reject = () => {
    if (reason.trim().length < 5) return setErrors({ reason: 'Give a reason (at least 5 characters)' });
    setErrors({});
    run(() => api.post(`/weighing/transactions/${id}/reject`, { reason: reason.trim() }), 'Transaction rejected');
  };

  const img = t && imageUri(t);
  const st = t && wStatus(t.status);
  const failed = t && (t.status === 'MISMATCH' || t.status === 'UNREADABLE');
  const canAct = t && can('weighing_review', 'approve');

  return (
    <ModalShell visible={!!id} onDismiss={onDismiss} busy={busy} icon="scale-balance" color={VIEW.main} maxWidth={VIEW.lg} title={t ? t.txn_no : 'Weighing'} subtitle={t ? `${t.machine_code} • ${t.machine_name}` : ''}>
      {error && !t ? <EmptyView error={error} onRetry={load} /> : !t ? <ActivityIndicator style={{ margin: 30 }} color={COLORS.primary} /> : (
        <View>
          <View style={[d.badge, { backgroundColor: st.bg }]}><Text style={[d.badgeText, { color: st.color }]}>{st.label}</Text></View>
          {!!img && (
            <Pressable onPress={() => setBig(!big)}>
              <Image source={{ uri: img }} style={[d.img, big && { height: 480 }]} resizeMode="contain" />
              <Text style={d.tap}>Tap the photo to {big ? 'shrink' : 'enlarge'}</Text>
            </Pressable>)}
          <Line k="Operator" v={t.operator_name} />
          <Line k={t.item_type === 'MATERIAL' ? 'Material' : 'Product'} v={t.item_name} />
          <Line k="Batch" v={t.batch_no} />
          <Line k="Entered weight" v={fmtW(t.entered_weight, t.unit)} bold />
          <Line k="Image detected weight" v={t.detected_weight == null ? 'Not read' : fmtW(t.detected_weight, t.unit)} bold />
          <Line k="Difference" v={t.difference == null ? '-' : fmtW(Math.abs(t.difference), t.unit)} />
          <Line k="Tolerance" v={t.tolerance == null ? '-' : fmtW(t.tolerance, t.unit)} />
          {t.verification_method === 'MANUAL' && <Line k="Verified" v={`Manually by ${t.reviewed_by_name || 'admin'}: ${t.review_reason || ''}`} />}
          <Line k="Date & time" v={when(t.created_at)} />

          {!!(t.history && t.history.length) && (
            <View style={{ marginTop: 14 }}>
              <Text style={d.sec}>HISTORY</Text>
              {t.history.map((h, i) => (
                <View key={i} style={d.hist}>
                  <Text style={d.histMain}>{h.action}{h.by_name ? `  •  ${h.by_name}` : ''}</Text>
                  <Text style={d.histSub}>{when(h.at)}{h.note ? `  •  ${h.note}` : ''}</Text>
                </View>
              ))}
            </View>)}

          {mode === 'manual' && (
            <View style={d.form}>
              <Text style={d.sec}>MANUAL VERIFICATION</Text>
              <Text style={d.help}>Check the photo yourself. Only verify if it shows the entered weight ({fmtW(t.entered_weight, t.unit)}). Your name and reason are saved in the audit history.</Text>
              <FormField label="Reason *" value={reason} onChangeText={setReason} error={errors.reason} maxLength={255} />
            </View>)}
          {mode === 'reject' && (
            <View style={d.form}>
              <Text style={d.sec}>REJECT TRANSACTION</Text>
              <FormField label="Reason *" value={reason} onChangeText={setReason} error={errors.reason} maxLength={255} />
            </View>)}
          <ErrorBox text={err} />

          {canAct && t.status !== 'REJECTED' && t.status !== 'VERIFIED' && (
            <View style={d.actions}>
              {mode === 'view' ? (
                <>
                  {t.has_image && (failed || t.status === 'IMAGE_UPLOADED') && (
                    <Button mode="outlined" icon="refresh" textColor={COLORS.text} style={d.btn} loading={busy} disabled={busy}
                      onPress={() => run(() => api.post(`/weighing/transactions/${id}/reverify`, {}, { timeout: 60000 }), 'Verification run again')}>Re-run OCR</Button>)}
                  {t.has_image && failed && (
                    <Button mode="outlined" icon="pencil" textColor={COLORS.primary} style={[d.btn, { borderColor: COLORS.primary }]} onPress={() => { setErrors({}); setMode('manual'); }}>Manual verify</Button>)}
                  <Button mode="contained" icon="close-circle" buttonColor={COLORS.danger} style={d.btn} onPress={() => { setErrors({}); setReason(''); setMode('reject'); }}>Reject</Button>
                </>
              ) : (
                <>
                  <Button mode="outlined" textColor={COLORS.text} style={[d.btn, { borderColor: COLORS.border }]} disabled={busy} onPress={() => { setMode('view'); setErrors({}); }}>Cancel</Button>
                  <Button mode="contained" icon="check" buttonColor={mode === 'reject' ? COLORS.danger : COLORS.green} style={d.btn} loading={busy} disabled={busy}
                    onPress={mode === 'manual' ? manual : reject}>{mode === 'manual' ? 'Save verification' : 'Confirm reject'}</Button>
                </>
              )}
            </View>)}
        </View>
      )}
    </ModalShell>
  );
}

// Admin: every weighing transaction with filters, photo and review.
export default function WeighingReviewScreen() {
  const [f, setF] = useState(blank);
  const [showFilters, setShowFilters] = useState(false);
  const [open, setOpen] = useState(null);
  const dBatch = useDebounce(f.batch_no, 400);
  const dFrom = useDebounce(f.from, 400);
  const dTo = useDebounce(f.to, 400);
  const set = (k) => (v) => setF((p) => ({ ...p, [k]: v }));

  const machines = useOptions('/machines', {}, (m) => ({ value: m.id, label: `${m.machine_code} - ${m.machine_name}` }));
  const staff = useOptions('/batches/staff', {}, (u) => ({ value: u.id, label: u.full_name }));
  const products = useOptions('/products', {}, (p) => ({ value: `P:${p.id}`, label: `Product: ${p.product_name}` }));
  const materials = useOptions('/materials', {}, (m) => ({ value: `M:${m.id}`, label: `Material: ${m.material_name}` }));
  const items = useMemo(() => [ALL, ...products, ...materials], [products, materials]);

  const params = useMemo(() => ({
    machine_id: f.machine_id || undefined,
    operator_id: f.operator_id || undefined,
    product_id: f.item && f.item.startsWith('P:') ? f.item.slice(2) : undefined,
    material_id: f.item && f.item.startsWith('M:') ? f.item.slice(2) : undefined,
    batch_no: dBatch.trim() || undefined,
    date_from: DATE_RE.test(dFrom) ? dFrom : undefined,
    date_to: DATE_RE.test(dTo) ? dTo : undefined,
    status: f.status || undefined,
  }), [f.machine_id, f.operator_id, f.item, f.status, dBatch, dFrom, dTo]);
  const list = usePagedList('/weighing/transactions', params);

  const first = useRef(true);
  useFocusEffect(useCallback(() => {
    if (first.current) { first.current = false; return; }
    list.silentReload();
  }, [list.silentReload]));

  const activeFilters = Object.keys(params).filter((k) => params[k] !== undefined).length;
  const dateErr = (v) => (v && !DATE_RE.test(v) ? 'Use YYYY-MM-DD' : undefined);

  const stBadge = (item) => { const st = wStatus(item.status); return <View style={[s.badge, { backgroundColor: st.bg, borderColor: `${st.color}33` }]}><Text style={[s.badgeText, { color: st.color }]} numberOfLines={1}>{st.label}</Text></View>; };
  const thumb = (item, size = 44) => {
    const img = imageUri(item);
    return img ? <Image source={{ uri: img }} style={[s.thumb, { width: size, height: size }]} />
      : <View style={[s.thumb, s.noThumb, { width: size, height: size }]}><MCI name="image-off-outline" size={size > 50 ? 22 : 18} color={COLORS.greyLight} /></View>;
  };
  const columns = [
    { key: 'photo', title: 'Photo', flex: 0.5, sort: false, render: (it) => thumb(it) },
    { key: 'machine_code', title: 'Machine', flex: 1.4, render: (it) => <CellSub text={`${it.machine_code} · ${it.machine_name}`} sub={it.operator_name} /> },
    { key: 'item_name', title: 'Item / batch', flex: 1.4, render: (it) => <CellSub text={it.item_name || '—'} sub={it.batch_no} /> },
    { key: 'entered_weight', title: 'Entered', flex: 0.9, align: 'right', mono: true, sort: (it) => Number(it.entered_weight) || 0, render: (it) => fmtW(it.entered_weight, it.unit), strong: true },
    { key: 'detected_weight', title: 'Image', flex: 0.9, align: 'right', mono: true, sort: (it) => Number(it.detected_weight) || 0, render: (it) => (it.detected_weight == null ? null : fmtW(it.detected_weight, it.unit)) },
    { key: 'difference', title: 'Diff', flex: 0.8, align: 'right', mono: true, sort: (it) => Math.abs(Number(it.difference) || 0), render: (it) => (it.difference == null ? null : fmtW(Math.abs(it.difference), it.unit)) },
    { key: 'created_at', title: 'When', flex: 1.1, render: (it) => when(it.created_at) },
    { key: 'status', title: 'Status', flex: 1.1, render: stBadge },
  ];

  return (
    <View style={s.wrap}>
      <PageToolbar icon="clipboard-check-outline" title="Weighing Review" desc="Every weighing with its machine photo. Check, re-run OCR, verify or reject."
        count={list.total} noun="transaction" search={f.batch_no} onSearch={set('batch_no')} placeholder="Search batch number">
        <FilterChips value={f.status} onChange={set('status')} options={W_STATUS_OPTIONS} style={{ marginTop: 12 }}>
          <Pressable style={({ hovered }) => [s.filterBtn, (activeFilters > 0 || showFilters) && { borderColor: COLORS.primary }, hovered && { backgroundColor: COLORS.primarySoft }]} onPress={() => setShowFilters(!showFilters)}>
            <MCI name="tune-variant" size={15} color={COLORS.primary} />
            <Text style={s.filterText}>{showFilters ? 'Hide filters' : `Filters${activeFilters ? ` (${activeFilters})` : ''}`}</Text>
          </Pressable>
        </FilterChips>
        {showFilters && (
          <View style={s.filters}>
            <FormRow>
              <SelectField label="Machine" value={f.machine_id} options={[ALL, ...machines]} onChange={set('machine_id')} />
              <SelectField label="Operator" value={f.operator_id} options={[ALL, ...staff]} onChange={set('operator_id')} />
            </FormRow>
            <SelectField label="Product / Material" value={f.item} options={items} onChange={set('item')} />
            <FormRow>
              <FormField label="From (YYYY-MM-DD)" value={f.from} onChangeText={set('from')} error={dateErr(f.from)} maxLength={10} />
              <FormField label="To (YYYY-MM-DD)" value={f.to} onChangeText={set('to')} error={dateErr(f.to)} maxLength={10} />
            </FormRow>
            <Button compact icon="filter-remove" textColor={COLORS.primary} style={{ alignSelf: 'flex-start' }} onPress={() => setF(blank)}>Clear all filters</Button>
          </View>)}
      </PageToolbar>

      <DataTable columns={columns} data={list.items} noun="transaction" total={list.total}
        loading={list.loading} error={list.error} onRetry={list.reload}
        refreshing={list.refreshing} onRefresh={list.refresh} onEndReached={list.loadMore} loadingMore={list.loadingMore} hasMore={list.hasMore}
        onRowPress={(it) => setOpen(it.id)}
        emptyIcon="scale-balance" emptyTitle="No weighing transactions" emptyMessage="Nothing matches these filters."
        card={(it) => ({
          icon: 'scale-balance', color: wStatus(it.status).color, title: `${it.machine_code} · ${it.machine_name}`,
          subtitle: [it.operator_name, it.item_name, it.batch_no].filter(Boolean).join('  ·  '),
          right: stBadge(it),
          meta: [
            <View key="w" style={s.cardRow}>
              {thumb(it, 56)}
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={s.weights}>Entered {fmtW(it.entered_weight, it.unit)}</Text>
                <Text style={s.line}>Image {it.detected_weight == null ? '—' : fmtW(it.detected_weight, it.unit)}  ·  Diff {it.difference == null ? '—' : fmtW(Math.abs(it.difference), it.unit)}</Text>
                <Text style={s.line}>{when(it.created_at)}</Text>
              </View>
            </View>,
          ],
        })} />

      <DetailModal id={open} onDismiss={() => setOpen(null)} onChanged={() => list.silentReload()} />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: COLORS.bg },
  filterBtn: { flexDirection: 'row', alignItems: 'center', height: 34, borderRadius: 17, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff', paddingHorizontal: 13 },
  filterText: { marginLeft: 6, fontWeight: '700', fontSize: 13, color: COLORS.primary },
  filters: { backgroundColor: '#fff', marginTop: 8, borderRadius: 14, padding: 14, borderWidth: 1, borderColor: COLORS.border },
  cardRow: { flexDirection: 'row', alignItems: 'center' },
  thumb: { borderRadius: 9, backgroundColor: COLORS.ink2 },
  noThumb: { backgroundColor: COLORS.greyBg, alignItems: 'center', justifyContent: 'center' },
  line: { color: COLORS.grey, fontSize: 12.5, fontWeight: '500', marginTop: 2 },
  weights: { color: COLORS.text, fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  badge: { alignSelf: 'flex-start', borderRadius: 7, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 3, maxWidth: '100%' },
  badgeText: { fontSize: 11.5, fontWeight: '700' },
});

const d = StyleSheet.create({
  badge: { alignSelf: 'flex-start', borderRadius: 7, paddingHorizontal: 10, paddingVertical: 4, marginBottom: 12 },
  badgeText: { fontSize: 12, fontWeight: '700' },
  img: { width: '100%', height: 240, borderRadius: 12, backgroundColor: COLORS.ink2 },
  tap: { textAlign: 'center', color: COLORS.grey, fontSize: 12, fontWeight: '500', marginTop: 6, marginBottom: 8 },
  line: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  k: { color: COLORS.grey, fontWeight: '500' },
  v: { color: COLORS.text, fontWeight: '600', flexShrink: 1, textAlign: 'right', marginLeft: 12, fontVariant: ['tabular-nums'] },
  sec: { fontSize: 11.5, fontWeight: '800', letterSpacing: 0.8, color: VIEW.main, marginBottom: 6, textTransform: 'uppercase' },
  help: { color: COLORS.textSoft, fontWeight: '500', marginBottom: 8, lineHeight: 19 },
  hist: { paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  histMain: { color: COLORS.text, fontWeight: '600', fontSize: 13 },
  histSub: { color: COLORS.grey, fontSize: 12, marginTop: 1 },
  form: { marginTop: 14, backgroundColor: COLORS.surface2, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: COLORS.line },
  actions: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 16 },
  btn: { borderRadius: 10, marginRight: 8, marginBottom: 8 },
});
