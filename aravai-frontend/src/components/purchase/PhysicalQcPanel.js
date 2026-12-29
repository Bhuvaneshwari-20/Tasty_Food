// Quality Check: GRN details (read only) -> manual inspection -> Quality Check Approval. Stock is added on approval.
import React, { useCallback, useEffect, useState } from 'react';
import { View, ScrollView } from 'react-native';
import { Text, Button } from 'react-native-paper';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import Badge from '../Badge';
import ModalShell from '../ModalShell';
import FormField from '../FormField';
import { ErrorBox, ModalFooter } from '../FormBits';
import { COLORS } from '../../theme';

const FIELDS = [['physical_condition', 'Material condition *'], ['appearance', 'Appearance *'], ['packaging_condition', 'Packaging condition *']];
const statusOf = (l) => (l.raw_qc_status === 'REJECTED' ? ['danger', 'QC Rejected'] : l.raw_qc_status !== 'PENDING' ? ['ok', 'QC Approved']
  : l.physical_status !== 'PENDING' ? ['info', 'Waiting for approval'] : ['warn', 'QC Pending']);
const when = (d) => new Date(d || Date.now()).toLocaleString('en-IN');

const Info = ({ rows }) => (
  <View style={{ flexDirection: 'row', flexWrap: 'wrap', backgroundColor: COLORS.bg, borderRadius: 10, padding: 10, marginBottom: 10 }}>
    {rows.map(([k, v]) => (
      <View key={k} style={{ minWidth: 150, flexGrow: 1, flexBasis: '33%', paddingVertical: 4, paddingRight: 8 }}>
        <Text style={{ fontSize: 11.5, color: COLORS.grey }}>{k}</Text>
        <Text style={{ fontWeight: '700' }}>{v || '-'}</Text>
      </View>
    ))}
  </View>
);

export default function PhysicalQcPanel() {
  const { can, user } = useAuth();
  const { toast } = useUi();
  const [items, setItems] = useState([]);
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState(null);   // { line, mode: 'inspect' | 'approve' }
  const [f, setF] = useState({});
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get('/purchase/physical-qc', { params: { all: 1 } })
    .then((r) => setItems(r.data.data.items.filter((x) => all || x.held_qty > 0 || (x.raw_qc_status === 'PENDING' && x.grn_status === 'POSTED')))).catch((e) => setErr(errMsg(e))), [all]);
  useEffect(() => { load(); }, [load]);

  const start = (line, mode) => {
    setErr('');
    setF(mode !== 'inspect' ? { remarks: '' } : {
      physical_condition: line.physical_condition || '', appearance: line.appearance || '', packaging_condition: line.packaging_condition || '',
      remarks: line.physical_remarks || '', quality: line.physical_status === 'REJECTED' ? 'REJECTED' : 'ACCEPTED',
    });
    setOpen({ line, mode });
  };
  const send = async (decision) => {
    setBusy(true); setErr('');
    try {
      const url = `/purchase/physical-qc/${open.line.id}`;
      if (open.mode === 'inspect') await api.post(url, { ...f, status: f.quality });
      else if (open.mode === 'reject') await api.post(`${url}/reject-stock`, { remarks: f.remarks });
      else await api.post(`${url}/decision`, { decision, remarks: f.remarks });
      setOpen(null); toast(open.mode === 'inspect' ? 'Submitted for approval' : 'Saved'); await load();
    } catch (e) { setErr(errMsg(e)); }
    setBusy(false);
  };
  const set = (k) => (x) => setF((p) => ({ ...p, [k]: x }));
  const l = open && open.line;
  const inspect = open && open.mode === 'inspect';

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }}>
      <Button mode="text" onPress={() => setAll((x) => !x)} style={{ alignSelf: 'flex-start' }}>{all ? 'Show pending only' : 'Show all with history'}</Button>
      {!open && <ErrorBox text={err} />}
      {!items.length && <Text style={{ color: COLORS.grey }}>Nothing is waiting for Quality Check.</Text>}
      {items.map((x) => {
        const [tone, text] = statusOf(x);
        const live = x.raw_qc_status === 'PENDING' && x.grn_status === 'POSTED';
        return (
          <View key={x.id} style={{ borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, padding: 14, marginBottom: 10, backgroundColor: '#fff' }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
              <Text style={{ fontWeight: '800', fontSize: 15, flexGrow: 1 }}>{x.material_name}</Text>
              <Badge tone="grey" text={x.grn_status === 'POSTED' ? 'GRN Completed' : 'GRN Cancelled'} />
              <Badge tone={tone} text={text} />
              {x.held_qty > 0 && <Badge tone="danger" text={`Stock on Hold: ${x.held_qty} ${x.unit || ''}`} />}
            </View>
            <Text style={{ color: COLORS.grey, marginTop: 4 }}>{`${x.grn_no} · ${x.vendor_name} · Received ${x.received_qty} ${x.unit || ''}`}</Text>
            {all && x.history.map((h, i) => <Text key={i} style={{ color: COLORS.grey, fontSize: 12 }}>{`${h.action.replace(/_/g, ' ')} · ${h.user_name} · ${when(h.created_at)}${h.remarks ? ` · ${h.remarks}` : ''}`}</Text>)}
            {x.held_qty > 0 && can('quality_check', 'approve') && (
              <Button mode="outlined" textColor={COLORS.danger} onPress={() => start(x, 'reject')} style={{ alignSelf: 'flex-start', marginTop: 10 }}>Reject held stock</Button>
            )}
            {live && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                {can('quality_check', 'create') && <Button mode="outlined" onPress={() => start(x, 'inspect')}>{x.physical_status === 'PENDING' ? 'Inspect' : 'Edit inspection'}</Button>}
                {can('quality_check', 'approve') && x.physical_status !== 'PENDING' && Number(x.checked_by) !== Number(user?.id)
                  && <Button mode="contained" buttonColor={COLORS.green} onPress={() => start(x, 'approve')}>Review & approve</Button>}
              </View>
            )}
          </View>
        );
      })}
      <ModalShell visible={!!open} onDismiss={() => setOpen(null)} busy={busy} icon="clipboard-check-outline" maxWidth={620}
        title={inspect ? 'Quality Check' : open?.mode === 'reject' ? 'Reject held stock' : 'Quality Check Approval'} subtitle={l ? `${l.material_name} · ${l.grn_no}` : ''}
        footer={l ? <ModalFooter onCancel={() => setOpen(null)} saving={busy} label={inspect ? 'Submit for Approval' : open.mode === 'reject' ? 'Reject stock' : 'Approve'}
          disabled={open.mode === 'approve' && l.physical_status !== 'ACCEPTED'} onSave={() => send('APPROVED')} /> : null}>
        {l ? (
          <View>
            <Info rows={[['GRN number', l.grn_no], ['GRN date', l.grn_date], ['PO number', l.po_number], ['Supplier', l.vendor_name],
              ['Material', l.material_name], ['Material code', l.material_code], ['Received quantity', `${l.received_qty} ${l.unit || ''}`], ['Invoice / Challan', l.invoice_no || l.challan_no]]} />
            {open.mode === 'reject' ? (
              <View>
                <Text style={{ marginBottom: 8 }}>{`${l.held_qty} ${l.unit || ''} will be removed from stock.`}</Text>
                <FormField label="Reason *" multiline value={f.remarks || ''} onChangeText={set('remarks')} maxLength={200} />
              </View>
            ) : inspect ? (
              <View>
                {FIELDS.map(([k, label]) => <FormField key={k} label={label} value={f[k] || ''} onChangeText={set(k)} maxLength={100} />)}
                <Text style={{ fontWeight: '700', marginBottom: 6 }}>Quality *</Text>
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                  {[['ACCEPTED', 'Good', COLORS.green], ['REJECTED', 'Not Good', COLORS.danger]].map(([val, label, color]) => (
                    <Button key={val} mode={f.quality === val ? 'contained' : 'outlined'} buttonColor={f.quality === val ? color : undefined}
                      textColor={f.quality === val ? '#fff' : color} onPress={() => set('quality')(val)}>{label}</Button>
                  ))}
                </View>
                <FormField label="Remarks (required for Not Good)" multiline value={f.remarks || ''} onChangeText={set('remarks')} maxLength={255} />
                <Info rows={[['Checked by', user?.full_name || user?.username], ['Inspection date', when()]]} />
              </View>
            ) : (
              <View>
                <Info rows={[...FIELDS.map(([k, label]) => [label.replace(' *', ''), l[k]]), ['Quality', l.physical_status === 'ACCEPTED' ? 'Good' : 'Not Good'],
                  ['Inspection remarks', l.physical_remarks], ['Checked by', l.checked_by_name], ['Inspection date', when(l.checked_at)]]} />
                <FormField label="Approval remarks (required to reject)" multiline value={f.remarks || ''} onChangeText={set('remarks')} maxLength={255} />
                <Button mode="outlined" textColor={COLORS.danger} disabled={busy} onPress={() => send('REJECTED')}>Reject</Button>
              </View>
            )}
            <ErrorBox text={err} />
          </View>
        ) : null}
      </ModalShell>
    </ScrollView>
  );
}
