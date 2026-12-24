import React, { useCallback, useMemo, useState } from 'react';
import { View, ScrollView, StyleSheet, Pressable, Image, Platform } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import api from '../api';
import { useAuth } from '../AuthContext';
import useLayout from '../hooks/useLayout';
import FadeIn from '../components/FadeIn';
import Badge from '../components/Badge';
import { NotificationBell } from '../components/NotificationCenter';
import ChangePasswordModal from '../components/ChangePasswordModal';
import TodayReceivedModal from '../components/TodayReceivedModal';
import AppHeader from '../components/shell/AppHeader';
import { COLORS, FONT, SHADOW, GRADIENT_INK } from '../theme';
import TodayListModal from '../components/TodayListModal';

const LOGO = require('../../assets/chilli-logo.png');

const FLOW = [
  ['batching', 'Batching', 'scale-balance', 'BatchList'], ['filtering', 'Filtering', 'filter-variant', 'FilteringList'],
  ['roasting', 'Roasting', 'fire', 'RoastingList'], ['grinding', 'Grinding', 'mortar-pestle', 'GrindingList'],
  ['blending', 'Blending', 'blender', 'BlendingList'], ['packing', 'Packing', 'package-variant-closed', 'PackingList'],
];
const BATCH_TONE = { IN_PROGRESS: 'warn', COMPLETED: 'ok', ON_HOLD: 'danger', OPEN: 'grey' };
const STOCK = { OK: ['In stock', 'ok'], SOON: ['Running low', 'warn'], LOW: ['Low stock', 'warn'], OUT: ['Out of stock', 'danger'] };

const total = (path, params) => api.get(path, { params: { ...params, limit: 1 } }).then((r) => r.data.data.total);
const kg = (n) => `${Number(Math.round(Number(n || 0) * 10) / 10).toLocaleString('en-IN')} kg`;
const inr = (n) => {
  const v = Number(n || 0);
  if (Math.abs(v) >= 1e7) return `₹${(v / 1e7).toFixed(2)} Cr`;
  if (Math.abs(v) >= 1e5) return `₹${(v / 1e5).toFixed(2)} L`;
  return `₹${Math.round(v).toLocaleString('en-IN')}`;
};
const cap = (t) => String(t || '').toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function Card({ title, icon, action, onAction, children, style }) {
  return (
    <View style={[s.card, SHADOW.sm, style]}>
      {!!title && (
        <View style={s.cardHead}>
          {!!icon && <View style={s.cardIcon}><MCI name={icon} size={17} color={COLORS.primary} /></View>}
          <Text style={s.cardTitle}>{title}</Text>
          <View style={{ flex: 1 }} />
          {!!action && (
            <Pressable onPress={onAction} hitSlop={8}>
              {({ hovered }) => <Text style={[s.link, hovered && { textDecorationLine: 'underline' }]}>{action} →</Text>}
            </Pressable>
          )}
        </View>
      )}
      {children}
    </View>
  );
}

export default function HomeScreen({ navigation, route }) {
  const { user, can } = useAuth();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const { isWide, isPhone, pad, width } = useLayout();
  const [d, setD] = useState({});
  const [pwOpen, setPwOpen] = useState(false);
  const [pwDone, setPwDone] = useState(false);
  const [recvOpen, setRecvOpen] = useState(false);
  const [listType, setListType] = useState(null);
  const weakPw = !!user.weak_password && !pwDone;

  // live numbers; each block fills in as its request finishes, a failed / not permitted one stays hidden or "—"
  useFocusEffect(useCallback(() => {
    let on = true;
    const job = (key, p) => p.then((val) => { if (on) setD((prev) => ({ ...prev, [key]: val })); }).catch(() => {});
    if (can('material', 'view')) job('mats', api.get('/material-overview/summary').then((r) => r.data.data.items || []));
    if (can('batching', 'view')) {
      job('today', api.get('/dashboard/today').then((r) => r.data.data));
      job('recent', api.get('/batches', { params: { limit: 6 } }).then((r) => r.data.data.items || []));
      job('inProgress', total('/batches', { status: 'IN_PROGRESS' }));
      job('hold', total('/batches', { status: 'ON_HOLD' }));
    }
    if (['indent', 'quotation', 'purchase_order', 'grn', 'vendor_payment'].some((m) => can(m, 'view'))) job('pur', api.get('/purchase/summary').then((r) => r.data.data));
    if (['customer', 'sales_order', 'sales_invoice', 'customer_receipt', 'production_request', 'finished_goods'].some((m) => can(m, 'view'))) job('sal', api.get('/sales/summary').then((r) => r.data.data));
    if (can('profit_report', 'view')) job('report', api.get('/sales/report').then((r) => r.data.data));
    return () => { on = false; };
  }, [])); // eslint-disable-line react-hooks/exhaustive-deps

  const first = (user.full_name || '').split(' ')[0] || user.full_name;
  const open = (screen) => navigation.navigate(screen);
  const today = new Date();
  const dateText = `${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][today.getDay()]}, ${today.getDate()} ${MONTH[today.getMonth()]} ${today.getFullYear()}`;

  // ---- today tiles (production) ----
  const t = d.today;
  const tiles = can('batching', 'view') ? [
    ['layers-triple-outline', 'Batches started', t ? String(t.started) : '—'],
    ['tray-arrow-down', 'Material received', t ? kg(t.received_kg) : '—'],
    ['tray-arrow-up', 'Material used', t ? kg(t.used_kg) : '—'],
    ['package-variant-closed', 'Packed', t ? kg(t.packed_kg) : '—'],
  ] : [];

  // ---- needs attention ----
  const lowStock = (d.mats || []).filter((m) => ['LOW', 'OUT', 'SOON'].includes(m.state)).length;
  const attention = [
    can('indent', 'approve') && d.pur && ['clipboard-check-outline', 'Indents to approve', d.pur.indents_pending_approval, 'IndentList', COLORS.warn],
    can('quotation', 'approve') && d.pur && ['file-document-multiple-outline', 'Quotations to approve', d.pur.quotations_pending_approval, 'QuotationList', COLORS.warn],
    can('purchase_order', 'approve') && d.pur && ['cart-check', 'POs to approve', d.pur.orders_pending_approval, 'PurchaseOrderList', COLORS.warn],
    can('grn', 'view') && d.pur && ['truck-delivery-outline', 'POs waiting for goods', d.pur.orders_to_receive, 'GrnList', COLORS.info],
    can('sales_order', 'approve') && d.sal && ['receipt-text-check-outline', 'Orders to accept', d.sal.orders_pending, 'SalesOrderList', COLORS.warn],
    can('sales_order', 'view') && d.sal && ['truck-fast-outline', 'Orders to deliver', d.sal.orders_to_deliver, 'SalesOrderList', COLORS.info],
    can('production_request', 'view') && d.sal && ['pot-steam-outline', 'Products to prepare', d.sal.production_active, 'ProductionRequestList', COLORS.primary],
    can('batching', 'view') && d.hold !== undefined && ['pause-circle-outline', 'Batches on hold', d.hold, 'BatchList', COLORS.danger],
    can('stock', 'view') && d.mats && ['alert-outline', 'Materials running low', lowStock, 'StockList', COLORS.danger],
  ].filter(Boolean);

  // ---- money snapshot ----
  const money = [
    d.sal && can('profit_report', 'view') && ['trending-up', 'Sales this month', inr(d.sal.month_sales), 'BusinessReport'],
    d.sal && can('profit_report', 'view') && ['finance', 'Profit this month', inr(d.sal.month_profit), 'BusinessReport', d.sal.month_profit < 0 ? COLORS.danger : COLORS.ok],
    d.sal && can('customer', 'view') && ['account-cash-outline', 'Customers owe you', inr(d.sal.receivable), 'CustomerList'],
    d.pur && can('vendor_payment', 'view') && ['cash-minus', 'You owe vendors', inr(d.pur.outstanding_payable), 'PaymentList'],
  ].filter(Boolean);

  const trend = useMemo(() => (d.report?.trend || []).slice(-6), [d.report]);
  const maxT = Math.max(1, ...trend.map((m) => Math.max(m.sales, m.purchases)));

  const flow = FLOW.filter(([m]) => can(m, 'view'));
  const stockRows = [...(d.mats || [])].sort((a, b) => ['OUT', 'LOW', 'SOON', 'OK'].indexOf(a.state) - ['OUT', 'LOW', 'SOON', 'OK'].indexOf(b.state)).slice(0, 6);
  const twoCol = width >= 1180;

  return (
    <View style={s.wrap}>
      {focused && <StatusBar style={isWide ? 'dark' : 'light'} />}
      {isWide && <AppHeader navigation={navigation} route={route} options={{ title: 'Dashboard' }} />}
      <ScrollView contentContainerStyle={{ paddingBottom: 48 }} showsVerticalScrollIndicator={false}>
        {weakPw && (
          <Pressable onPress={() => setPwOpen(true)} accessibilityRole="button"
            style={{ flexDirection: 'row', alignItems: 'center', margin: pad, marginBottom: 0, padding: 14, borderRadius: 14, backgroundColor: '#FFF4E5', borderWidth: 1, borderColor: COLORS.warn }}>
            <MCI name="shield-alert-outline" size={22} color={COLORS.warn} />
            <Text style={{ flex: 1, marginLeft: 10, color: COLORS.text }}>Your password is too short / easy to guess. Tap here to set a stronger password.</Text>
            <MCI name="chevron-right" size={20} color={COLORS.grey} />
          </Pressable>
        )}
        {/* ---------- hero ---------- */}
        <LinearGradient colors={GRADIENT_INK} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
          style={[s.hero, isWide ? { margin: pad, marginBottom: 0, borderRadius: 22 } : { paddingTop: insets.top + 12 }]}>
          <View pointerEvents="none" style={s.heroGlow} />
          <View pointerEvents="none" style={s.heroGlow2} />
          <View style={s.heroTop}>
            {!isWide && (
              <LinearGradient colors={['#F4B740', '#D8461B']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.mLogo}>
                <Image source={LOGO} style={{ width: 22, height: 22 }} resizeMode="contain" />
              </LinearGradient>
            )}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.heroDate}>{dateText}</Text>
              <Text style={[s.heroTitle, isPhone && { fontSize: 24 }]} numberOfLines={1}>{greeting()}, {first}</Text>
            </View>
            {!isWide && <NotificationBell tone="dark" />}
          </View>
          <Text style={s.heroSub}>{user.role_name} · here is what is happening in the factory today.</Text>

                  {tiles.length > 0 && (
            <View style={[s.tiles, isPhone && { marginHorizontal: -4 }]}>
              {tiles.map(([icon, label, value]) => (
                <View key={label} style={{ width: isPhone ? '50%' : '25%', padding: isPhone ? 4 : 6 }}>
                  <Pressable style={s.tile} disabled={label === 'Material received' && !can('grn', 'view')}
                    onPress={() => (label === 'Material received' ? setRecvOpen(true) : setListType({ 'Batches started': 'batches', 'Material used': 'used', Packed: 'packed' }[label]))}>
                    <View style={s.tileIcon}><MCI name={icon} size={18} color={COLORS.accent} /></View>
                    <Text style={s.tileValue} numberOfLines={1}>{value}</Text>
                    <Text style={s.tileLabel} numberOfLines={1}>{label} today</Text>
                  </Pressable>
                </View>
              ))}
            </View>
          )}
        </LinearGradient>

        <View style={{ paddingHorizontal: pad, paddingTop: 18 }}>
          {/* ---------- needs attention + money ---------- */}
          <View style={{ flexDirection: twoCol ? 'row' : 'column', marginHorizontal: twoCol ? -8 : 0 }}>
            {attention.length > 0 && (
              <FadeIn from={10} style={twoCol ? { flex: 1.1, marginHorizontal: 8 } : null}>
                <Card title="Needs your attention" icon="bell-badge-outline">
                  <View style={s.attGrid}>
                    {attention.map(([icon, label, n, screen, color]) => (
                      <View key={label} style={{ width: isPhone ? '100%' : '50%', padding: 4 }}>
                        <Pressable onPress={() => open(screen)} style={({ hovered, pressed }) => [s.att, hovered && { borderColor: '#D9CFC4', backgroundColor: COLORS.surface2 }, pressed && { transform: [{ scale: 0.99 }] }]}>
                          <View style={[s.attIcon, { backgroundColor: `${color}12` }]}><MCI name={icon} size={19} color={color} /></View>
                          <Text style={s.attLabel} numberOfLines={1}>{label}</Text>
                          <Text style={[s.attNum, !n && { color: COLORS.greyLight }]}>{n || 0}</Text>
                          <MCI name="chevron-right" size={18} color={COLORS.greyLight} />
                        </Pressable>
                      </View>
                    ))}
                  </View>
                </Card>
              </FadeIn>
            )}
            {money.length > 0 && (
              <FadeIn from={10} delay={80} style={twoCol ? { flex: 1, marginHorizontal: 8 } : null}>
                <Card title="Business snapshot" icon="chart-box-outline" action={can('profit_report', 'view') ? 'Full report' : null} onAction={() => open('BusinessReport')}>
                  <View style={s.moneyGrid}>
                    {money.map(([icon, label, value, screen, color]) => (
                      <Pressable key={label} onPress={() => open(screen)} style={({ hovered }) => [s.moneyCell, { width: money.length === 1 ? '100%' : '50%' }, hovered && { backgroundColor: COLORS.surface2 }]}>
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                          <MCI name={icon} size={15} color={COLORS.grey} />
                          <Text style={s.moneyLabel} numberOfLines={1}>{label}</Text>
                        </View>
                        <Text style={[s.moneyValue, color && { color }]} numberOfLines={1}>{value}</Text>
                      </Pressable>
                    ))}
                  </View>
                  {trend.length > 0 && (
                    <View style={{ marginTop: 14 }}>
                      <View style={s.legend}>
                        <View style={[s.legendDot, { backgroundColor: COLORS.primary }]} /><Text style={s.legendText}>Sales</Text>
                        <View style={[s.legendDot, { backgroundColor: COLORS.accent, marginLeft: 14 }]} /><Text style={s.legendText}>Purchases</Text>
                        <View style={{ flex: 1 }} /><Text style={s.legendText}>Last 6 months</Text>
                      </View>
                      <View style={s.chart}>
                        {[0.25, 0.5, 0.75, 1].map((g) => <View key={g} style={[s.gridLine, { bottom: `${g * 100}%` }]} />)}
                        {trend.map((m) => (
                          <View key={m.month} style={s.barCol}>
                            <View style={s.barPair}>
                              <View style={[s.bar, { height: `${(m.sales / maxT) * 100}%`, backgroundColor: COLORS.primary }]} />
                              <View style={[s.bar, { height: `${(m.purchases / maxT) * 100}%`, backgroundColor: COLORS.accent }]} />
                            </View>
                          </View>
                        ))}
                      </View>
                      <View style={{ flexDirection: 'row' }}>
                        {trend.map((m) => <Text key={m.month} style={s.barLabel}>{MONTH[Number(m.month.slice(5, 7)) - 1]}</Text>)}
                      </View>
                    </View>
                  )}
                </Card>
              </FadeIn>
            )}
          </View>

          {/* ---------- production flow ---------- */}
          {flow.length > 0 && (
            <FadeIn from={10} delay={120}>
              <Card title="Production flow" icon="factory" action={can('batching', 'view') ? 'All batches' : null} onAction={() => open('BatchList')}
                style={{ marginTop: 16 }}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.flow}>
                  {flow.map(([m, name, icon, screen], i) => (
                    <React.Fragment key={m}>
                      <Pressable onPress={() => open(screen)} style={({ hovered }) => [s.step, hovered && { backgroundColor: '#fff', borderColor: COLORS.border }]}>
                        <View style={s.stepIcon}><MCI name={icon} size={22} color={COLORS.primary} /></View>
                        <Text style={s.stepNo}>STEP {i + 1}</Text>
                        <Text style={s.stepName}>{name}</Text>
                      </Pressable>
                      {i < flow.length - 1 && <View style={s.stepLine}><MCI name="chevron-right" size={18} color={COLORS.greyLight} /></View>}
                    </React.Fragment>
                  ))}
                </ScrollView>
                {d.inProgress !== undefined && (
                  <View style={s.flowFoot}>
                    <Badge tone="warn" text={`${d.inProgress} in progress`} />
                    <Badge tone="danger" text={`${d.hold || 0} on hold`} style={{ marginLeft: 8 }} />
                  </View>
                )}
              </Card>
            </FadeIn>
          )}

          {/* ---------- recent batches + stock ---------- */}
          <View style={{ flexDirection: twoCol ? 'row' : 'column', marginHorizontal: twoCol ? -8 : 0, marginTop: 16 }}>
            {can('batching', 'view') && (
              <FadeIn from={10} delay={160} style={twoCol ? { flex: 1.25, marginHorizontal: 8 } : { marginBottom: 16 }}>
                <Card title="Recent batches" icon="package-variant-closed" action="View all" onAction={() => open('BatchList')}>
                  {!isPhone && (
                    <View style={s.thead}>
                      <Text style={[s.th, { flex: 1.2 }]}>Batch</Text>
                      <Text style={[s.th, { flex: 1.4 }]}>Product</Text>
                      <Text style={[s.th, { flex: 0.8, textAlign: 'right' }]}>Qty</Text>
                      <Text style={[s.th, { flex: 1, paddingLeft: 16 }]}>Stage</Text>
                      <Text style={[s.th, { flex: 1 }]}>Status</Text>
                    </View>
                  )}
                  {(d.recent || []).map((b) => (isPhone ? (
                    <Pressable key={b.id} onPress={() => navigation.navigate('BatchDetail', { id: b.id })} style={s.mRow}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={s.tdStrong} numberOfLines={1}>{b.batch_no}</Text>
                        <Text style={s.tdSub} numberOfLines={1}>{b.product_name} · {Number(b.planned_qty_kg)} kg · {cap(b.current_stage)}</Text>
                      </View>
                      <Badge tone={BATCH_TONE[b.status] || 'grey'} text={cap(b.status)} />
                    </Pressable>
                  ) : (
                    <Pressable key={b.id} onPress={() => navigation.navigate('BatchDetail', { id: b.id })}>
                      {({ hovered }) => (
                        <View style={[s.trow, hovered && { backgroundColor: '#FBF8F4' }]}>
                          <Text style={[s.tdStrong, { flex: 1.2 }]} numberOfLines={1}>{b.batch_no}</Text>
                          <Text style={[s.td, { flex: 1.4 }]} numberOfLines={1}>{b.product_name}</Text>
                          <Text style={[s.td, { flex: 0.8, textAlign: 'right', fontVariant: ['tabular-nums'] }]}>{Number(b.planned_qty_kg)} kg</Text>
                          <Text style={[s.td, { flex: 1, paddingLeft: 16 }]} numberOfLines={1}>{cap(b.current_stage)}</Text>
                          <View style={{ flex: 1 }}><Badge tone={BATCH_TONE[b.status] || 'grey'} text={cap(b.status)} /></View>
                        </View>
                      )}
                    </Pressable>
                  )))}
                  {d.recent && !d.recent.length && <Text style={s.empty}>No batches yet</Text>}
                </Card>
              </FadeIn>
            )}
            {can('material', 'view') && (
              <FadeIn from={10} delay={200} style={twoCol ? { flex: 1, marginHorizontal: 8 } : null}>
                <Card title="Stock watch" icon="cube-outline" action={can('stock', 'view') ? 'Material stock' : null} onAction={() => open('StockList')}>
                  {stockRows.map((m) => {
                    const [label, tone] = STOCK[m.state] || STOCK.OK;
                    const unit = String(m.unit || '').toLowerCase();
                    return (
                      <View key={m.id} style={s.stockRow}>
                        <View style={[s.stockDot, { backgroundColor: tone === 'ok' ? COLORS.ok : tone === 'warn' ? COLORS.warn : COLORS.danger }]} />
                        <Text style={[s.tdStrong, { flex: 1 }]} numberOfLines={1}>{m.material_name}</Text>
                        <Text style={[s.td, { fontVariant: ['tabular-nums'], marginRight: 12 }]}>{Number(m.current_stock).toLocaleString('en-IN', { maximumFractionDigits: 2 })} {unit}</Text>
                        <Badge tone={tone} text={label} />
                      </View>
                    );
                  })}
                  {d.mats && !d.mats.length && <Text style={s.empty}>No material stock yet</Text>}
                </Card>
              </FadeIn>
            )}
          </View>
        </View>
      </ScrollView>
      <TodayReceivedModal visible={recvOpen} onDismiss={() => setRecvOpen(false)} />
        <TodayListModal type={listType} onDismiss={() => setListType(null)} />
      <ChangePasswordModal visible={pwOpen} onDismiss={() => setPwOpen(false)} reason={weakPw ? 'Set a password of at least 6 characters with letters and numbers.' : ''}
        onSaved={() => { setPwOpen(false); setPwDone(true); }} />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: COLORS.bg },
  hero: { padding: 24, paddingBottom: 22, overflow: 'hidden' },
  heroGlow: { position: 'absolute', right: -60, top: -140, width: 380, height: 380, borderRadius: 190, backgroundColor: 'rgba(233,162,31,0.10)', ...(Platform.OS === 'web' ? { filter: 'blur(60px)' } : null) },
  heroGlow2: { position: 'absolute', left: '30%', bottom: -200, width: 340, height: 340, borderRadius: 170, backgroundColor: 'rgba(184,38,26,0.20)', ...(Platform.OS === 'web' ? { filter: 'blur(70px)' } : null) },
  heroTop: { flexDirection: 'row', alignItems: 'center' },
  mLogo: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  heroDate: { color: COLORS.accent, fontSize: 12.5, fontWeight: '700', letterSpacing: 0.4, textTransform: 'uppercase' },
  heroTitle: { fontFamily: FONT.display, color: '#fff', fontSize: 30, fontWeight: '800', letterSpacing: -0.8, marginTop: 4 },
  heroSub: { color: 'rgba(255,255,255,0.66)', fontSize: 14, marginTop: 6 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 18, marginHorizontal: -6 },
  tile: { borderRadius: 14, padding: 14, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  tileIcon: { width: 32, height: 32, borderRadius: 9, backgroundColor: 'rgba(233,162,31,0.14)', alignItems: 'center', justifyContent: 'center' },
  tileValue: { fontFamily: FONT.display, color: '#fff', fontSize: 24, fontWeight: '800', letterSpacing: -0.6, marginTop: 10, fontVariant: ['tabular-nums'] },
  tileLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 12.5, fontWeight: '500', marginTop: 2 },

  card: { backgroundColor: '#fff', borderRadius: 16, padding: 18, borderWidth: 1, borderColor: COLORS.border },
  cardHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 14 },
  cardIcon: { width: 30, height: 30, borderRadius: 9, backgroundColor: COLORS.primarySoft, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  cardTitle: { fontFamily: FONT.display, fontSize: 16, fontWeight: '800', color: COLORS.text, letterSpacing: -0.2 },
  link: { fontSize: 13, fontWeight: '700', color: COLORS.primary },

  attGrid: { flexDirection: 'row', flexWrap: 'wrap', margin: -4 },
  att: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: COLORS.line, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12, backgroundColor: '#fff' },
  attIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginRight: 11 },
  attLabel: { flex: 1, fontSize: 13.5, fontWeight: '600', color: COLORS.textSoft },
  attNum: { fontFamily: FONT.display, fontSize: 19, fontWeight: '800', color: COLORS.text, marginHorizontal: 6, fontVariant: ['tabular-nums'] },

  moneyGrid: { flexDirection: 'row', flexWrap: 'wrap', borderWidth: 1, borderColor: COLORS.line, borderRadius: 12, overflow: 'hidden' },
  moneyCell: { padding: 12, borderRightWidth: 1, borderBottomWidth: 1, borderColor: COLORS.line },
  moneyLabel: { fontSize: 12, color: COLORS.grey, fontWeight: '600', marginLeft: 6, flex: 1 },
  moneyValue: { fontFamily: FONT.display, fontSize: 20, fontWeight: '800', color: COLORS.text, marginTop: 6, letterSpacing: -0.4, fontVariant: ['tabular-nums'] },
  legend: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  legendDot: { width: 9, height: 9, borderRadius: 3, marginRight: 6 },
  legendText: { fontSize: 12, color: COLORS.grey, fontWeight: '600' },
  chart: { height: 130, flexDirection: 'row', alignItems: 'flex-end', borderBottomWidth: 1, borderBottomColor: COLORS.border },
  gridLine: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: COLORS.line },
  barCol: { flex: 1, height: '100%', justifyContent: 'flex-end', alignItems: 'center' },
  barPair: { flexDirection: 'row', alignItems: 'flex-end', height: '100%' },
  bar: { width: 14, marginHorizontal: 2, borderTopLeftRadius: 4, borderTopRightRadius: 4, minHeight: 2 },
  barLabel: { flex: 1, textAlign: 'center', fontSize: 11.5, color: COLORS.grey, marginTop: 6, fontWeight: '600' },

  flow: { alignItems: 'center', flexGrow: 1, justifyContent: 'space-between' },
  step: { alignItems: 'center', paddingVertical: 12, paddingHorizontal: 10, borderRadius: 14, borderWidth: 1, borderColor: 'transparent', minWidth: 104 },
  stepIcon: { width: 50, height: 50, borderRadius: 15, backgroundColor: COLORS.primarySoft, borderWidth: 1, borderColor: COLORS.primary100, alignItems: 'center', justifyContent: 'center' },
  stepNo: { fontSize: 10.5, fontWeight: '700', color: COLORS.greyLight, letterSpacing: 0.8, marginTop: 8 },
  stepName: { fontSize: 13.5, fontWeight: '700', color: COLORS.text, marginTop: 1 },
  stepLine: { paddingHorizontal: 2 },
  flowFoot: { flexDirection: 'row', marginTop: 10, paddingTop: 12, borderTopWidth: 1, borderTopColor: COLORS.line },

  thead: { flexDirection: 'row', backgroundColor: COLORS.surface2, borderRadius: 8, paddingVertical: 9, paddingHorizontal: 10, borderWidth: 1, borderColor: COLORS.line },
  th: { fontSize: 11, fontWeight: '700', color: COLORS.grey, letterSpacing: 0.5, textTransform: 'uppercase' },
  trow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 10, borderBottomWidth: 1, borderBottomColor: COLORS.line, borderRadius: 6 },
  mRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  td: { fontSize: 13.5, color: COLORS.textSoft, fontWeight: '500' },
  tdStrong: { fontSize: 13.5, color: COLORS.text, fontWeight: '700' },
  tdSub: { fontSize: 12.5, color: COLORS.grey, marginTop: 2 },
  stockRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  stockDot: { width: 8, height: 8, borderRadius: 4, marginRight: 10 },
  empty: { textAlign: 'center', color: COLORS.grey, paddingVertical: 16, fontSize: 13 },
});
