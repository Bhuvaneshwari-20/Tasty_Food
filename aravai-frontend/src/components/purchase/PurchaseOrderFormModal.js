import React, { useEffect, useMemo, useState } from 'react';
import { View, Pressable } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import ModalShell from '../ModalShell';
import FormField from '../FormField';
import FormRow from '../FormRow';
import SelectField from '../SelectField';
import DateField from '../DateField';
import useOptions from '../../hooks/useOptions';
import { ErrorBox, ModalFooter, Label, InfoBox, todayStr } from '../FormBits';
import { LineCard, TotalsBox, Segmented } from './FormParts';
import AwardComparison from './AwardComparison';
import { usePurchaseLookups, priceLine, totals, num, qtyText, addDays, LONG } from '../../purchase';
import { COLORS, money } from '../../theme';

const SOURCES = [
  { value: 'QUOTATION', label: 'From quotation', icon: 'file-document-multiple-outline' },
  { value: 'DIRECT', label: 'Direct from indent', icon: 'flash-outline' }
];

const pendingIn = (c) => !!c && c.quotations.some((q) => q.status === 'SUBMITTED');

const splitTerms = (s) => String(s || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);

export default function PurchaseOrderFormModal({ visible, indentId, quotationId, id, onDismiss, onSaved }) {
  const { can } = useAuth();
  const { data: lk } = usePurchaseLookups(visible);

  const indents = useOptions(
    '/purchase/indents',
    { open: 'true' },
    (i) => ({
      value: i.id,
      label: `${i.indent_no} · ${i.department} · ${i.items_text || ''}`.slice(0, 90)
    }),
    visible && !indentId && !id
  );

  const [f, setF] = useState({});
  const [indent, setIndent] = useState(null);
  const [quotes, setQuotes] = useState([]);
  const [cmp, setCmp] = useState(null);
  const [apprQuotes, setApprQuotes] = useState([]);

  useEffect(() => {
    if (!visible || indentId || id || quotationId) return;

    api.get('/purchase/quotations', {
      params: { status: 'APPROVED', limit: 200 }
    })
      .then((r) => setApprQuotes((r.data.data.items || []).filter((q) => !q.po_count)))
      .catch(() => setApprQuotes([]));

  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const [awarding, setAwarding] = useState(false);
  const [lines, setLines] = useState([]);
  const [quote, setQuote] = useState(null);

  const [terms, setTerms] = useState([]);
  const [termList, setTermList] = useState([]);

  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const set = (k) => (val) =>
    setF((p) => ({ ...p, [k]: val }));

  const setLine = (i, k) => (val) =>
    setLines((ls) =>
      ls.map((l, j) => (j === i ? { ...l, [k]: val } : l))
    );

  // Build item list from indent, quotation and existing PO
  const build = (ind, quotation, po) => {
    const ql = quotation?.lines || [];
    const anyChosen = ql.some((l) => l.is_chosen);

    const qMap = new Map(
      ql
        .filter((l) => !anyChosen || l.is_chosen)
        .map((l) => [l.indent_detail_id, l])
    );

    const pMap = new Map(
      (po?.lines || []).map((l) => [l.indent_detail_id, l])
    );

    return ind.lines
      .filter((l) => !quotation || qMap.has(l.id))
      .map((l) => {
        const ql2 = qMap.get(l.id);
        const pl = pMap.get(l.id);

        const pending = Math.round(
          (l.pending_qty + (pl ? pl.ordered_qty : 0)) * 1000
        ) / 1000;

        const def = pl
          ? pl.ordered_qty
          : Math.min(pending, ql2 ? ql2.quantity : pending);

        return {
          indent_detail_id: l.id,
          name: l.material_description,
          unit: l.material_units,
          spec: l.specification,
          pending,
          on: po ? !!pl : pending > 0,
          ordered_qty: def > 0 ? String(def) : '',
          rate: pl ? String(pl.rate) : ql2 ? String(ql2.rate) : '',
          disc_percent: pl
            ? String(pl.discount_percent || '')
            : ql2 ? String(ql2.disc_percent || '') : '',
          gst_percent: pl
            ? String(pl.gst_percent || '')
            : ql2 ? String(ql2.gst_percent || '') : ''
        };
      })
      .filter((l) => po || l.pending > 0);
  };

  const loadIndent = async (iid, source) => {
    setIndent(null);
    setQuotes([]);
    setLines([]);
    setCmp(null);

    if (!iid) return null;

    const ind = (await api.get(`/purchase/indents/${iid}`)).data.data;
    setIndent(ind);

    const qs = (
      await api.get('/purchase/quotations', {
        params: { status: 'APPROVED', limit: 100 }
      })
    ).data.data.items;

    setQuotes(qs);

    let c = null;

    try {
      c = (
        await api.get(`/purchase/indents/${iid}/comparison`)
      ).data.data;
    } catch (e) {
      c = null;
    }

    setCmp(c);

    if (source === 'DIRECT') setLines(build(ind));

    return { ind, qs, c };
  };

  const pickQuotation = async (qid, ind = indent) => {
    clearFromQuote();
    set('quotation_id')(qid);
    setLines([]);

    if (!qid || !ind) return;

    try {
      const q = (await api.get(`/purchase/quotations/${qid}`)).data.data;

      setQuote(q);
      setTerms(splitTerms(q.standard_terms));

      setF((p) => ({
        ...p,
        quotation_id: qid,
        vendor_id: q.vendor_id,
        payment_terms: q.payment_terms || '',
        freight_amount: q.freight_amount ? String(q.freight_amount) : '',
        additional_charges: q.additional_charges ? String(q.additional_charges) : '',
        additional_terms: q.additional_terms || '',
                notes: q.remarks || '',
        delivery_date:
          p.delivery_date ||
          (q.delivery_days != null ? addDays(p.po_date, q.delivery_days) : '')
      }));

      setLines(build(ind, q));
    } catch (x) {
      setErr(errMsg(x));
    }
  };
  const clearFromQuote = () => {
  setQuote(null);
  setTerms([]);
  setF((p) => ({ ...p, payment_terms: '', freight_amount: '', additional_charges: '', additional_terms: '' }));
};

  const toggleTerm = (t) =>
    setTerms((cur) =>
      cur.includes(t)
        ? cur.filter((x) => x !== t)
        : [...cur, t]
    );

  // Approve the best vendor(s) of the quotation
  const awardNow = async (awards) => {
    if (!indent) return;

    setAwarding(true);
    setErr('');

    try {
      await api.post(
        `/purchase/indents/${indent.id}/award`,
        { awards },
        LONG
      );

      setF((p) => ({ ...p, quotation_id: null }));

      const r = await loadIndent(indent.id, 'QUOTATION');

      if (r && r.qs.length === 1) {
        await pickQuotation(r.qs[0].id, r.ind);
      }

    } catch (x) {
      setErr(errMsg(x));
    }

    setAwarding(false);
  };

  // Load PO details and Terms & Conditions master
  useEffect(() => {
    if (!visible) return;

    api.get('/terms')
      .then((r) =>
        setTermList((r.data.data || []).map((t) => t.term_text))
      )
      .catch(() => setTermList([]));

    setErrors({});
    setErr('');
    setSaving(false);
    setIndent(null);
    setQuotes([]);
    setCmp(null);
    setLines([]);
    setQuote(null);

    setTerms([]); // Nothing is ticked by default

    (async () => {
      try {
        if (id) {
          const po = (
            await api.get(`/purchase/orders/${id}`)
          ).data.data;

          // Saved standard terms come back ticked
          const std = String(po.standard_terms || '')
            .split(/\r?\n/)
            .map((x) => x.trim())
            .filter(Boolean);

          setTerms(std);

          setF({
            source: po.quotation_id ? 'QUOTATION' : 'DIRECT',
            indent_id: po.indent_id,
            quotation_id: po.quotation_id,
            vendor_id: po.vendor_id,
            po_date: po.po_date,
            delivery_date: po.delivery_date || '',
            delivery_address: po.delivery_address || '',
            payment_terms: po.payment_terms || '',
            payment_days:
              po.payment_days != null
                ? String(po.payment_days)
                : '',
            advance_amount: po.advance_amount
              ? String(po.advance_amount)
              : '',
            freight_amount: po.freight_amount
              ? String(po.freight_amount)
              : '',
            additional_charges: po.additional_charges
              ? String(po.additional_charges)
              : '',
            subject: po.subject || '',
            additional_terms: po.additional_terms || '',
            notes: po.notes || ''
          });

          const ind = (
            await api.get(`/purchase/indents/${po.indent_id}`)
          ).data.data;

          setIndent(ind);

          const q = po.quotation_id
            ? (
                await api.get(`/purchase/quotations/${po.quotation_id}`)
              ).data.data
            : null;

          setQuote(q);
          setLines(build(ind, q, po));

          return;
        }

        const source = quotationId ? 'QUOTATION' : 'DIRECT';

        setF({
          source,
          indent_id: indentId || null,
          quotation_id: null,
          vendor_id: null,
          po_date: todayStr(),
          delivery_date: '',
          delivery_address: 'Aravai Masala factory',
          payment_terms: '',
          payment_days: '',
          advance_amount: '',
          freight_amount: '',
          additional_charges: '',
          subject: '',
          additional_terms: '',
          notes: ''
        });

        if (indentId) {
          const r = await loadIndent(indentId, source);

          if (quotationId && r) {
            await pickQuotation(quotationId, r.ind);
          } else if (r && r.qs.length === 1 && !pendingIn(r.c)) {
            setF((p) => ({ ...p, source: 'QUOTATION' }));
            await pickQuotation(r.qs[0].id, r.ind);
          } else if (r && (r.qs.length || pendingIn(r.c))) {
            setF((p) => ({ ...p, source: 'QUOTATION' }));
            setLines([]);
          }
        }

      } catch (x) {
        setErr(errMsg(x));
      }
    })();

  }, [visible, id, indentId, quotationId]); // eslint-disable-line react-hooks/exhaustive-deps
     const changeSource = (s) => {
    clearFromQuote();
    setF((p) => ({
      ...p,
      source: s,
      quotation_id: null,
      vendor_id: s === 'DIRECT' ? p.vendor_id : null
    }));

    setLines(s === 'DIRECT' && indent ? build(indent) : []);
  };
   const pickIndent = async (iid) => {
    clearFromQuote();
    setF((p) => ({ ...p, indent_id: iid, quotation_id: null }));

    try {
      const r = await loadIndent(iid, f.source);

      if (r && f.source === 'QUOTATION' && !r.qs.length && !pendingIn(r.c)) {
        changeSource('DIRECT');
      } else if (r && f.source === 'QUOTATION' && r.qs.length === 1 && !pendingIn(r.c)) {
        await pickQuotation(r.qs[0].id, r.ind);
      }
    } catch (x) {
      setErr(errMsg(x));
    }
  };
  const vendorOpts = useMemo(
    () =>
      (lk?.vendors || []).map((v) => ({
        value: v.id,
        label: `${v.vendor_name}${v.city ? ` · ${v.city}` : ''}`
      })),
    [lk]
  );

  const quoteOpts = quotes.map((q) => ({
    value: q.id,
    label: `${q.vendor_name} · ${money(q.total_amount)} · ${q.group_no || q.quotation_no}`
  }));

  const fromQuote = f.source === 'QUOTATION';

  const apprOpts = apprQuotes.map((q) => ({
    value: q.id,
    label: `${q.group_no || q.quotation_no} · ${q.vendor_name} · ${money(q.total_amount)}`
  }));

  const pickApproved = async (qid) => {
    const q = apprQuotes.find((x) => x.id === qid);

    if (!q) return;

    setF((p) => ({
      ...p,
      indent_id: q.indent_id,
      quotation_id: null
    }));

    try {
      const r = await loadIndent(q.indent_id, 'QUOTATION');

      if (r) await pickQuotation(qid, r.ind);

    } catch (x) {
      setErr(errMsg(x));
    }
  };

  const vendorName = fromQuote
    ? (
        quotes.find((q) => q.id === f.quotation_id)?.vendor_name ||
        (lk?.vendors || []).find((v) => v.id === f.vendor_id)?.vendor_name
      )
    : null;

  const groupNo = cmp?.quotations?.find((q) => q.group_no)?.group_no;

  const showCompare = fromQuote && !!indent && !id && pendingIn(cmp);

  const priced = lines.map((l) =>
    l.on
      ? priceLine(
          num(l.ordered_qty),
          num(l.rate),
          num(l.disc_percent),
          num(l.gst_percent)
        )
      : null
  );

  const t = totals(
    priced.filter(Boolean),
    num(f.freight_amount),
    num(f.additional_charges)
  );

  // Save PO
  const save = async () => {
    const e = {};

    if (!f.indent_id) e.indent = 'Select the indent';

    if (fromQuote && !f.quotation_id) {
      e.quotation = showCompare
        ? 'Approve the best vendor first'
        : 'Select the vendor';
    }

    if (!fromQuote && !f.vendor_id) {
      e.vendor = 'Select the vendor';
    }

    const on = lines.filter((l) => l.on);

    if (!on.length) {
      e.lines = 'Tick at least one item to order';
    }

    lines.forEach((l, i) => {
      if (!l.on) return;

      const q = num(l.ordered_qty);

      if (!(q > 0)) {
        e[`q${i}`] = 'Enter the quantity';
      } else if (q > l.pending + 0.0005) {
        e[`q${i}`] = `Only ${l.pending} pending`;
      }

      if (!(num(l.rate) > 0)) {
        e[`r${i}`] = 'Enter the rate';
      }
    });

    if (f.delivery_date && f.po_date && f.delivery_date < f.po_date) {
      e.delivery_date = 'Before the PO date';
    }

    if (num(f.advance_amount) > t.total) {
      e.advance = 'More than the PO total';
    }

    setErrors(e);

    if (Object.keys(e).length) {
      if (e.quotation) setErr(e.quotation);
      return;
    }

    setSaving(true);
    setErr('');

    const body = {
      indent_id: f.indent_id,
      quotation_id: fromQuote ? f.quotation_id : undefined,
      vendor_id: fromQuote ? undefined : f.vendor_id,
      po_date: f.po_date,
      delivery_date: f.delivery_date || undefined,
      delivery_address: f.delivery_address,
      payment_terms: f.payment_terms,
      payment_days: f.payment_days || undefined,
      advance_amount: f.advance_amount || 0,
      freight_amount: f.freight_amount || 0,
      additional_charges: f.additional_charges || 0,
      subject: f.subject,
      standard_terms: terms.join('\n'),
      additional_terms: f.additional_terms,
      notes: f.notes,

      lines: on.map((l) => ({
        indent_detail_id: l.indent_detail_id,
        ordered_qty: l.ordered_qty,
        rate: l.rate,
        discount_percent: l.disc_percent || 0,
        gst_percent: l.gst_percent || 0
      }))
    };

    try {
      const r = id
        ? await api.put(`/purchase/orders/${id}`, body)
        : await api.post('/purchase/orders', body);

      setSaving(false);

      onSaved && onSaved(r.data.data);

    } catch (x) {
      setErr(errMsg(x));
      setSaving(false);
    }
  };

  return (
    <ModalShell
      visible={visible}
      onDismiss={onDismiss}
      busy={saving || awarding}
      icon="cart-outline"
      maxWidth={showCompare ? 980 : 800}
      title={id ? 'Edit Purchase Order' : 'New Purchase Order v2'}
      subtitle={
        indent
          ? `${indent.indent_no} · ${indent.department}`
          : 'Order items from a vendor'
      }
      footer={
        <ModalFooter
          onCancel={onDismiss}
          onSave={save}
          saving={saving}
          disabled={!indent || awarding}
          label={id ? 'Save & Send for Approval' : 'Create PO'}
        />
      }
    >
      <View>
        <Label>PO SOURCE</Label>

        <Segmented
          options={SOURCES}
          value={f.source}
          onChange={changeSource}
          disabled={!!id || !!quotationId}
        />

        {!indentId && !id && !quotationId && fromQuote && (
          <SelectField
            label="Approved quotation no *"
            value={f.quotation_id}
            options={apprOpts}
            onChange={pickApproved}
            error={errors.quotation}
          />
        )}

        {!indentId && !id && !quotationId && fromQuote && !apprOpts.length && (
          <InfoBox text="No approved quotation is waiting for a PO. Approve a quotation first, or choose Direct from indent." />
        )}

        {!indentId && !id && !fromQuote && (
          <SelectField
            label="Indent *"
            value={f.indent_id}
            options={indents}
            onChange={pickIndent}
            error={errors.indent}
          />
        )}

        {!indentId && !id && !fromQuote && !indents.length && (
          <InfoBox text="No approved indent is waiting for purchase. Approve an indent first." />
        )}

        {showCompare && (
          <>
            <Label style={{ marginTop: 6 }}>
              {`QUOTATION ${groupNo || ''} · COMPARE THE VENDORS`.trim()}
            </Label>

            <Text
              style={{
                color: COLORS.grey,
                fontSize: 12.5,
                fontWeight: '600',
                marginBottom: 8
              }}
            >
              Tap the best vendor's card (or pick per item) and press
              "Approve selection". The PO is then made for the approved vendor.
            </Text>

            {!can('quotation', 'approve') && (
              <InfoBox text="Only a user who can approve quotations can select the vendor. Ask them to approve it first." />
            )}

            <AwardComparison
              cmp={cmp}
              canAward={
                can('quotation', 'approve') &&
                cmp.indent.can_award &&
                !awarding
              }
              onAward={awardNow}
              onAction={(kind, q) => {
                if (kind === 'po' && q.status === 'APPROVED') {
                  pickQuotation(q.id);
                }
              }}
              can={(m, a) =>
                m === 'purchase_order' && a === 'create' && can(m, a)
              }
              open={cmp.indent.can_award}
            />
          </>
        )}

        {fromQuote && !!indent && (
          quotes.length || id
            ? (
              <SelectField
                label="Approved vendor *"
                value={f.quotation_id}
                options={quoteOpts}
                onChange={(q) => pickQuotation(q)}
                error={errors.quotation}
                disabled={!!id || !!quotationId}
              />
            )
            : !showCompare && (
              <InfoBox text="This indent has no quotation waiting or selected. Add a quotation first, or choose Direct from indent." />
            )
        )}

        {fromQuote
          ? (
            !!vendorName && (
              <InfoBox
                tone="ok"
                text={`Vendor: ${vendorName} (from the quotation)${
                  quote &&
                  quote.chosen_count > 0 &&
                  quote.chosen_count < quote.lines.length
                    ? `. Only the ${quote.chosen_count} item${
                        quote.chosen_count > 1 ? 's' : ''
                      } awarded to this vendor are listed`
                    : ''
                }`}
              />
            )
          )
          : (
            <SelectField
              label="Vendor *"
              value={f.vendor_id}
              options={vendorOpts}
              onChange={set('vendor_id')}
              error={errors.vendor}
            />
          )
        }

        {!!indent && (
          <>
            <Label style={{ marginTop: 6 }}>ITEMS TO ORDER</Label>

            {!lines.length && (
              <InfoBox
                text={
                  fromQuote && !f.quotation_id
                    ? (
                      showCompare
                        ? 'Approve the best vendor above to see the items.'
                        : 'Select the vendor to see the items.'
                    )
                    : 'Nothing is pending to order on this indent.'
                }
              />
            )}

            {lines.map((l, i) => (
              <LineCard
                key={l.indent_detail_id}
                index={i}
                title={l.name}
                dim={!l.on}
                subtitle={`Pending on indent ${qtyText(l.pending, l.unit)}${
                  l.spec ? ` · ${l.spec}` : ''
                }`}
              >
                <Pressable
                  onPress={() => setLine(i, 'on')(!l.on)}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    marginTop: -4,
                    marginBottom: 8
                  }}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: l.on }}
                >
                  <MCI
                    name={
                      l.on
                        ? 'checkbox-marked'
                        : 'checkbox-blank-outline'
                    }
                    size={21}
                    color={l.on ? COLORS.primary : COLORS.grey}
                  />

                  <Text
                    style={{
                      marginLeft: 8,
                      fontWeight: '700',
                      color: COLORS.textSoft
                    }}
                  >
                    Order this item
                  </Text>
                </Pressable>

                {l.on && (
                  <>
                    <FormRow>
                      <FormField
                        label={`Order qty (${l.unit || ''}) *`}
                        numeric
                        value={l.ordered_qty}
                        onChangeText={setLine(i, 'ordered_qty')}
                        error={errors[`q${i}`]}
                      />

                      <FormField
                        label="Rate (₹) *"
                        numeric
                        value={l.rate}
                        onChangeText={setLine(i, 'rate')}
                        error={errors[`r${i}`]}
                      />

                      <FormField
                        label="Discount %"
                        numeric
                        value={l.disc_percent}
                        onChangeText={setLine(i, 'disc_percent')}
                      />

                      <FormField
                        label="GST %"
                        numeric
                        value={l.gst_percent}
                        onChangeText={setLine(i, 'gst_percent')}
                      />
                    </FormRow>

                    <Text
                      style={{
                        textAlign: 'right',
                        fontWeight: '800',
                        color: COLORS.text,
                        marginTop: -4,
                        marginBottom: 8
                      }}
                    >
                      Line total {money(priced[i]?.total)}
                    </Text>
                  </>
                )}
              </LineCard>
            ))}

            <ErrorBox text={errors.lines} />
          </>
        )}

        <Label style={{ marginTop: 6 }}>DELIVERY & PAYMENT</Label>

        <FormRow>
          <DateField
            label="PO date *"
            value={f.po_date}
            onChangeText={set('po_date')}
          />

          <DateField
            label="Expected delivery"
            value={f.delivery_date}
            onChangeText={set('delivery_date')}
            error={errors.delivery_date}
            min={f.po_date}
            hint={
              fromQuote && quote?.delivery_days != null
                ? `Quotation: ${quote.delivery_days} days from PO date`
                : undefined
            }
          />
        </FormRow>

        <FormField
          label="Delivery location"
          value={f.delivery_address || ''}
          onChangeText={set('delivery_address')}
          maxLength={500}
        />

        <FormRow>
          <FormField
            label="Payment terms"
            value={f.payment_terms || ''}
            onChangeText={set('payment_terms')}
            maxLength={100}
          />

          <FormField
            label="Credit days"
            digits
            value={f.payment_days || ''}
            onChangeText={set('payment_days')}
            maxLength={3}
          />

          <FormField
            label="Advance to pay (₹)"
            numeric
            value={f.advance_amount || ''}
            onChangeText={set('advance_amount')}
            error={errors.advance}
          />
        </FormRow>

        <FormRow>
          <FormField
            label="Freight (₹)"
            numeric
            value={f.freight_amount || ''}
            onChangeText={set('freight_amount')}
          />

          <FormField
            label="Other charges (₹)"
            numeric
            value={f.additional_charges || ''}
            onChangeText={set('additional_charges')}
          />
        </FormRow>

        <TotalsBox
          rows={[
            { label: 'Taxable value', value: t.sub },
            { label: 'GST', value: t.gst },
            num(f.freight_amount) > 0 && {
              label: 'Freight',
              value: num(f.freight_amount)
            },
            num(f.additional_charges) > 0 && {
              label: 'Other charges',
              value: num(f.additional_charges)
            },
            { label: 'PO total', value: t.total, grand: true }
          ]}
        />

        <FormField
          label="Subject"
          value={f.subject || ''}
          onChangeText={set('subject')}
          maxLength={255}
        />

        <Label style={{ marginTop: 6 }}>TERMS & CONDITIONS</Label>

        {!termList.length && !terms.length && (
          <InfoBox text="No terms in the master yet. Add them under Masters > Terms & Conditions, or type them in Other terms below." />
        )}

      {[...new Set([...(fromQuote ? splitTerms(quote?.standard_terms) : termList), ...terms])].map((pt) => {
          const on = terms.includes(pt);

          return (
            <Pressable
              key={pt}
              onPress={() => toggleTerm(pt)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              style={{
                flexDirection: 'row',
                alignItems: 'flex-start',
                paddingVertical: 5
              }}
            >
              <MCI
                name={
                  on
                    ? 'checkbox-marked'
                    : 'checkbox-blank-outline'
                }
                size={20}
                color={on ? COLORS.primary : COLORS.grey}
              />

              <Text
                style={{
                  flex: 1,
                  marginLeft: 8,
                  color: on ? COLORS.text : COLORS.textSoft,
                  fontSize: 13.5,
                  lineHeight: 19
                }}
              >
                {pt}
              </Text>
            </Pressable>
          );
        })}

        <FormField
          label="Other terms (one per line)"
          value={f.additional_terms || ''}
          onChangeText={set('additional_terms')}
          multiline
          maxLength={5000}
        />

        <FormField
          label="Notes"
          value={f.notes || ''}
          onChangeText={set('notes')}
          maxLength={255}
        />

        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}