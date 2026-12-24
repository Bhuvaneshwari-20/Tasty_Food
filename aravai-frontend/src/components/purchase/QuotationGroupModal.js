import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button } from 'react-native-paper';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import ModalShell from '../ModalShell';
import { ErrorBox, InfoBox } from '../FormBits';
import AwardComparison from './AwardComparison';
import { LONG, loadCompany, downloadXlsx, quotationsSheet } from '../../purchase';
import { printQuotations } from '../../printDoc';
import { COLORS, VIEW } from '../../theme';

// One quotation = every vendor that quoted for the indent. Shows them side by side; the approver picks the best vendor
// (tap a vendor card = all items from him, or pick per item) and presses "Approve selection".
// onAction(kind, quotation) is passed on to the list screen: 'view' | 'reject' | 'edit' | 'email' | 'po' | 'indent'
export default function QuotationGroupModal({ visible, indentId, groupNo, onDismiss, onAction, onChanged, reloadKey }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const [cmp, setCmp] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!indentId) return;
    setErr('');
    try { setCmp((await api.get(`/purchase/indents/${indentId}/comparison`)).data.data); } catch (x) { setErr(errMsg(x)); }
  }, [indentId]);
  useEffect(() => { if (visible) load(); else setCmp(null); }, [visible, load, reloadKey]);

  const open = !!cmp && cmp.indent.can_award;
  const canAward = open && can('quotation', 'approve') && !busy;
  const approved = cmp ? cmp.quotations.filter((q) => q.status === 'APPROVED') : [];
  const act = (kind, q) => onAction(kind, { ...q, indent_id: indentId });

  const onAward = async (awards) => {
    setBusy(true); setErr('');
    try {
      const r = (await api.post(`/purchase/indents/${indentId}/award`, { awards }, LONG)).data.data;
      const sent = (r.emails || []).filter((e) => e.sent).length;
      toast(`Selection approved${r.emails?.length ? ` · e-mail sent to ${sent} of ${r.emails.length} vendor(s)` : ''}`);
      await load();
      onChanged && onChanged();
    } catch (x) { setErr(errMsg(x)); }
    setBusy(false);
  };


  const loadAll = () => Promise.all(cmp.quotations.map(async (q) => (await api.get(`/purchase/quotations/${q.id}`)).data.data));
const exportXlsx = async () => { try { downloadXlsx(`${groupNo || 'Quotation'}.xlsx`, 'Quotation', quotationsSheet(await loadAll()), [5, 36, 12, 8, 12, 8, 8, 14]); } catch (x) { setErr(errMsg(x)); } };
const exportPdf = async () => { try { if (!printQuotations(await loadAll(), await loadCompany(), groupNo || 'Quotation')) toast('Printing works in the web app'); } catch (x) { setErr(errMsg(x)); } };
  const btn = (label, color, onPress, mode = 'outlined') => (
    <Button key={label} mode={mode} onPress={onPress} textColor={mode === 'outlined' ? color : undefined} buttonColor={mode === 'contained' ? color : undefined}
      style={{ borderRadius: 10, marginLeft: 8, marginTop: 4, borderColor: color }}>{label}</Button>
  );

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={busy} icon="file-document-multiple-outline" color={VIEW.main} maxWidth={VIEW.xl}
      title={groupNo ? `Quotation ${groupNo}` : 'Quotation'}
      subtitle={cmp ? `Indent ${cmp.indent.indent_no} · ${cmp.quotations.length} vendor${cmp.quotations.length === 1 ? '' : 's'}` : ''}


      footer={cmp ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', flex: 1 }}>

          {btn('Excel', COLORS.textSoft, exportXlsx)}
{btn('PDF', COLORS.textSoft, exportPdf)}
          {btn('Open indent', COLORS.textSoft, () => act('indent', {}))}
          {approved.length > 0 && open && can('purchase_order', 'create') && btn('Create PO', COLORS.green, () => onAction('po', { indent_id: indentId }), 'contained')}
        </View>
      ) : null}>
      <View>
        <ErrorBox text={err} />
        {!!cmp && open && !can('quotation', 'approve') && cmp.quotations.some((q) => q.status === 'SUBMITTED') && (
          <InfoBox text="Waiting for a user who can approve quotations to select the best vendor." />
        )}
        {!!cmp && <AwardComparison cmp={cmp} canAward={canAward} onAward={onAward} onAction={act} can={can} open={open} />}
      </View>
    </ModalShell>
  );
}