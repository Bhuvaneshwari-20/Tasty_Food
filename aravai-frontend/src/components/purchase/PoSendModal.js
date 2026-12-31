import React, { useCallback, useEffect, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { Modal, View, Pressable, Linking } from 'react-native';
import { Text, Button } from 'react-native-paper';
import api, { errMsg, getToken } from '../../api';
import { LONG } from '../../purchase';
import { COLORS } from '../../theme';
import FilePickField, { uploadDoc } from '../FilePickField';
import DocList from '../DocList';
import { API_URL } from '../../config';
// ids of the POs already sent, and a function to load them again
export function useSentPos() {
  const [ids, setIds] = useState([]);
  const reload = useCallback(() => { api.get('/purchase-docs/sent/po').then((r) => setIds(r.data.data)).catch(() => {}); }, []);
  useFocusEffect(reload); // fresh when the person comes back to the screen
  return [ids, reload];
}

// Send an approved PO: 1) choose WhatsApp or Mail  2) send  3) upload the proof (PDF / image)
export default function PoSendModal({ visible, po, sent, onDismiss, onSaved }) {
  const [via, setVia] = useState(null);
  const [file, setFile] = useState(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (visible) { setVia(null); setFile(null); setMsg(''); setBusy(false); } }, [visible]);

  const send = async () => {
    setMsg('');
    if (via === 'WHATSAPP') {
      const digits = String(po.vendor_mobile || '').replace(/\D/g, '');
      if (digits.length < 10) return setMsg('No valid mobile number for this vendor in Vendor Master.');
      const rs = (n) => `Rs. ${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
const text = [
  `*Purchase Order ${po.po_number}*`,
  `Date: ${po.po_date}`,
  `Vendor: ${po.vendor_name}`,
  '',
  ...(po.lines || []).map((l, i) => `${i + 1}. ${l.material_description} - ${l.ordered_qty} ${l.unit} x ${rs(l.rate)} = ${rs(l.line_total)}`),
  '',
  `*Total: ${rs(po.total_amount)}*`,
  po.delivery_date && `Delivery date: ${po.delivery_date}`,
  po.delivery_address && `Delivery at: ${po.delivery_address}`,
  po.payment_terms && `Payment: ${po.payment_terms}`,
  po.standard_terms && `Terms:\n${po.standard_terms}`,
].filter((x) => x !== null && x !== undefined && x !== false).join('\n');
      return Linking.openURL(`https://wa.me/91${digits.slice(-10)}?text=${encodeURIComponent(text)}`);
    }
    setBusy(true);
    try {
      const r = (await api.post(`/purchase/orders/${po.id}/email`, {}, LONG)).data.data;
      setMsg(r.email.sent ? 'Mail sent. Now upload the proof.' : r.email.message);
    } catch (e) { setMsg(errMsg(e)); }
    setBusy(false);
  };

  const save = async () => {
    if (!file) return setMsg('Upload the proof (PDF or image) before saving.');
    setBusy(true);
    try {
      await uploadDoc('po_proof', po.id, file, { send_via: via });
      onSaved();
    } catch (e) { setMsg(errMsg(e)); setBusy(false); }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDismiss}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 16 }}>
        <View style={{ backgroundColor: '#fff', borderRadius: 16, padding: 16, width: '100%', maxWidth: 420, alignSelf: 'center' }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 }}>
            <Text style={{ fontSize: 17, fontWeight: '700' }}>{sent ? 'Sent' : 'Send'} {po?.po_number}</Text>
            <Pressable onPress={onDismiss} hitSlop={10}><Text style={{ fontSize: 18 }}>✕</Text></Pressable>
          </View>
          {sent ? <DocList type="po_proof" id={visible ? po?.id : null} title="Proof of sending" /> : (
            <>
              <View style={{ flexDirection: 'row', marginBottom: 12 }}>
                {[['WHATSAPP', 'WhatsApp', 'whatsapp'], ['MAIL', 'Mail', 'email-outline']].map(([v, label, icon]) => (
                  <Button key={v} icon={icon} mode={via === v ? 'contained' : 'outlined'} style={{ marginRight: 8 }}
                    buttonColor={via === v ? COLORS.primary : undefined} textColor={via === v ? '#fff' : COLORS.primary}
                    onPress={() => { setVia(v); setMsg(''); }}>{label}</Button>
                ))}
              </View>
              {!!via && (
                <>
                  <Button icon="download" textColor={COLORS.primary} style={{ marginBottom: 8 }}
                    onPress={() => Linking.openURL(`${API_URL}/purchase-docs/po-pdf/${po.id}?token=${encodeURIComponent(getToken() || '')}`)}>
                    Download Supplier Copy
                  </Button>
                  <Button mode="outlined" loading={busy} disabled={busy} textColor={COLORS.primary} onPress={send} style={{ marginBottom: 12 }}>
                    {via === 'WHATSAPP' ? 'Open WhatsApp' : 'Send mail now'}
                  </Button>
                  <FilePickField label="Proof of sending (PDF / image) *" value={file} onChange={setFile} />
                </>
              )}
              {!!msg && <Text style={{ color: COLORS.danger, marginBottom: 8 }}>{msg}</Text>}
              <Button mode="contained" buttonColor={COLORS.primary} textColor="#fff" disabled={!via || busy} onPress={save}>Save proof</Button>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}