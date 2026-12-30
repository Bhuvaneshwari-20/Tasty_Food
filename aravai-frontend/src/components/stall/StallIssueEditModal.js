import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import api, { errMsg } from '../../api';
import ModalShell from '../ModalShell';
import FormField from '../FormField';
import { ErrorBox, InfoBox, ModalFooter } from '../FormBits';
import { TotalsBox } from '../purchase/FormParts';
import { num } from '../../productionUtils';
import { n, pendingOf } from '../../stall';
import { fmt } from '../../theme';

// Correct the packets of one issue. row = a row of the issue history { issue_id, stall_item_id, ... }
// More packets leave Finished Goods, fewer packets go back to it. Sold / returned packets cannot be taken out.
export default function StallIssueEditModal({ stall, row, onDismiss, onSaved }) {
  const item = (stall?.items || []).find((i) => i.id === row?.stall_item_id);
  const lots = (item?.lots || []).filter((l) => l.issue_id === row?.issue_id);
  const old = lots.reduce((a, l) => a + n(l.issued_qty), 0);
  const free = Math.min(item ? pendingOf(item) : 0, lots.reduce((a, l) => a + n(l.issued_qty) - n(l.returned_qty), 0));
  const min = Math.max(1, old - free);
  const [qty, setQty] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { if (row) { setQty(String(old)); setErr(''); setSaving(false); } }, [row]); // eslint-disable-line react-hooks/exhaustive-deps

  const q = num(qty);
  const diff = q - old;
  const save = async () => {
    if (!Number.isInteger(q) || q < min) { setErr(`Enter whole packets, ${fmt(min)} or more`); return; }
    if (!diff) { onDismiss(); return; }
    setSaving(true); setErr('');
    try {
      await api.put(`/stalls/${stall.id}/issues/${row.issue_id}`, { stall_item_id: row.stall_item_id, quantity: q });
      setSaving(false);
      onSaved(`Issued quantity changed from ${fmt(old)} to ${fmt(q)}`);
    } catch (x) { setErr(errMsg(x)); setSaving(false); }
  };

  return (
    <ModalShell visible={!!row} onDismiss={onDismiss} busy={saving} icon="pencil-outline" maxWidth={520}
      title="Edit Issued Quantity" subtitle={row ? `${row.product_name}${row.packing_size_label ? ` · ${row.packing_size_label}` : ''}` : ''}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label="Save Quantity" />}>
      <View>
        <FormField label="Issued packets *" digits value={qty} onChangeText={(v) => { setQty(v); setErr(''); }} hint={`Now ${fmt(old)} · cannot be less than ${fmt(min)}`} />
        {q > 0 && diff !== 0 && q >= min && (
          <InfoBox text={diff > 0 ? `${fmt(diff)} more packets will be taken from Finished Goods` : `${fmt(-diff)} packets will go back to Finished Goods`} />
        )}
        <TotalsBox rows={[{ label: 'Sold', text: fmt(item?.sold) }, { label: 'Returned', text: fmt(item?.returned) },
          { label: 'At stall after this change', text: fmt(Math.max(0, (item ? pendingOf(item) : 0) + (q >= min ? diff : 0))), grand: true }]} />
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}
