import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Text, Button } from 'react-native-paper';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import ModalShell from '../ModalShell';
import Badge from '../Badge';
import { ErrorBox } from '../FormBits';
import LinesTable from './LinesTable';
import { TotalsBox } from './FormParts';
import { EmailChip, RejectionHistory } from './QuotationExtras';
import { statusOf, qtyText } from '../../purchase';
import { COLORS, money } from '../../theme';

// Read-only quotation with its actions. onAction(kind, quotation): 'select' | 'reject' | 'edit' | 'cancel' | 'po' | 'indent' | 'email'
// reloadKey: change it to load the quotation again (after a resend)
export default function QuotationViewModal({ visible, id, onDismiss, onAction, reloadKey }) {
  const { can } = useAuth();
  const [q, setQ] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!visible || !id) return;
    setErr('');
    api.get(`/purchase/quotations/${id}`).then((r) => setQ(r.data.data)).catch((x) => setErr(errMsg(x)));
  }, [visible, id, reloadKey]);
  useEffect(() => { if (!visible) setQ(null); }, [visible]);

  const st = q ? statusOf('quotation', q.status) : null;
  const open = !!q && ['APPROVED', 'QUOTATION_RECEIVED', 'PARTIALLY_ORDERED'].includes(q.indent_status); // indent can still be ordered
  const partial = !!q && q.chosen_count > 0 && q.chosen_count < q.lines.length;
  const btn = (kind, label, color, mode = 'outlined') => (
    <Button key={kind} mode={mode} onPress={() => onAction(kind, q)} textColor={mode === 'outlined' ? color : undefined} buttonColor={mode === 'contained' ? color : undefined}
      style={{ borderRadius: 10, marginLeft: 8, marginTop: 4, borderColor: color }}>{label}</Button>
  );
  return (
    <ModalShell visible={visible} onDismiss={onDismiss} icon="file-document-multiple-outline" maxWidth={760}
      title={q ? `${q.quotation_no} · ${q.vendor_name}` : 'Quotation'} subtitle={q ? `Indent ${q.indent_no} · ${q.department}${q.revision > 1 ? ` · rev ${q.revision}` : ''}` : ''}
      footer={q ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', flex: 1 }}>
          {btn('indent', 'Open indent', COLORS.textSoft)}
          {q.status === 'SUBMITTED' && can('quotation', 'edit') && btn('edit', 'Edit', COLORS.primary)}
          {q.status === 'REJECTED' && open && can('quotation', 'edit') && btn('edit', 'Edit & resend', COLORS.primary)}
          {['SUBMITTED', 'APPROVED', 'REJECTED'].includes(q.status) && q.po_count === 0 && can('quotation', 'edit') && btn('cancel', 'Cancel', COLORS.danger)}
          {q.status === 'APPROVED' && can('quotation', 'approve') && btn('email', q.email_status ? 'Resend email' : 'Send email', COLORS.info)}
          {q.status === 'SUBMITTED' && can('quotation', 'approve') && btn('reject', 'Reject', COLORS.danger)}
          {q.status === 'SUBMITTED' && can('quotation', 'approve') && btn('select', 'Approve & select', COLORS.ok, 'contained')}
          {q.status === 'APPROVED' && open && can('purchase_order', 'create') && btn('po', 'Create PO', COLORS.green, 'contained')}
        </View>
      ) : null}>
      <View>
        <ErrorBox text={err} />
        {!!q && (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginBottom: 10, gap: 6 }}>
              <Badge tone={st.tone} text={st.label} />
              {q.revision > 1 && <Badge tone="info" dot={false} text={`rev ${q.revision}`} />}
              <EmailChip doc={q} />
              {partial && <Badge tone="accent" dot={false} text={`Awarded ${q.chosen_count} of ${q.lines.length} items`} />}
              <Text style={{ color: COLORS.grey, fontWeight: '600', fontSize: 12.5 }}>
                {[q.quotation_date, q.vendor_ref_no && `Ref ${q.vendor_ref_no}`, q.valid_until && `valid till ${q.valid_until}`].filter(Boolean).join(' · ')}
              </Text>
            </View>
            {!!q.email_status && <Text style={{ color: /^Sent/.test(q.email_status) ? COLORS.ok : COLORS.warn, fontSize: 12.5, fontWeight: '600', marginBottom: 8 }}>{q.email_status}</Text>}
            <LinesTable rows={q.lines} columns={[
              { key: 'material_description', label: 'Item', flex: 2.4, width: 160, bold: true, render: (l) => (partial ? `${l.material_description}${l.is_chosen ? '  (awarded)' : '  (not awarded)'}` : l.material_description) },
              { key: 'quantity', label: 'Qty', flex: 1, width: 90, align: 'right', render: (l) => qtyText(l.quantity, l.unit) },
              { key: 'rate', label: 'Rate', flex: 1, width: 90, align: 'right', render: (l) => money(l.rate) },
              { key: 'disc_percent', label: 'Disc %', flex: 0.8, width: 70, align: 'right', render: (l) => (l.disc_percent ? `${l.disc_percent}%` : '-') },
              { key: 'gst_percent', label: 'GST %', flex: 0.8, width: 70, align: 'right', render: (l) => `${l.gst_percent}%` },
              { key: 'line_total', label: 'Total', flex: 1.2, width: 110, align: 'right', bold: true, render: (l) => money(l.line_total) },
            ]} />
            <TotalsBox rows={[
              { label: 'Taxable value', value: q.sub_total }, { label: 'GST', value: q.gst_total },
              q.freight_amount > 0 && { label: 'Freight', value: q.freight_amount },
              q.additional_charges > 0 && { label: `Other charges${q.charges_note ? ` (${q.charges_note})` : ''}`, value: q.additional_charges },
              { label: 'Quotation total', value: q.total_amount, grand: true },
            ]} />
            {[['Delivery', [q.delivery_days != null && `${q.delivery_days} days from PO`, q.delivery_period].filter(Boolean).join(' · ')], ['Payment terms', q.payment_terms],
            ['Terms', q.standard_terms], ['Other terms', q.additional_terms],
              ['Remarks', q.remarks], [q.status === 'REJECTED' ? 'Rejection reason' : 'Approval remarks', q.approval_remarks],
              ['Vendor', [q.vendor_mobile, q.vendor_email, q.vendor_gst && `GST ${q.vendor_gst}`].filter(Boolean).join(' · ')],
              ['Entered by', q.created_by_name], [q.status === 'REJECTED' ? 'Rejected by' : 'Approved by', q.approved_by_name]]
              .filter(([, val]) => val).map(([k, val]) => (
                <Text key={k} style={{ fontSize: 13, color: COLORS.text, marginTop: 4 }}><Text style={{ color: COLORS.grey, fontWeight: '700' }}>{k}: </Text>{val}</Text>
              ))}
            <RejectionHistory history={q.history} />
          </>
        )}
      </View>
    </ModalShell>
  );
}
