import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, ScrollView, Pressable, TextInput, StyleSheet } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import api, { errMsg } from '../../api';
import usePagedList from '../../hooks/usePagedList';
import useDebounce from '../../hooks/useDebounce';
import useOptions from '../../hooks/useOptions';
import useLayout from '../../hooks/useLayout';
import ModalShell from '../../components/ModalShell';
import FormField from '../../components/FormField';
import ConfirmDialog from '../../components/ConfirmDialog';
import RecipeHistoryDrawer from '../../components/RecipeHistoryDrawer';
import { filterOf, roastOf, processOf, modeShort } from '../../components/RecipeTimeline';
import PageToolbar from '../../components/PageToolbar';
import Badge from '../../components/Badge';
import DataTable, { CellMain } from '../../components/ui/DataTable';
import { COLORS } from '../../theme';

/* =====================================================================================================
 * Recipe Management (product-wise)
 *   The product is CREATED here (just the name). Its size + MRP are added later in Product & MRP.
 *   Every material of a product has a PROCESSES dropdown (checkboxes: Filtering, Roasting, Grinding, Blending, Packing).
 *   The material goes through the ticked processes ONLY. Nothing is ticked automatically and any combination is allowed (at least one must be ticked).
 *   Every change is saved as a new recipe version. KG PER 1 KG = kg of the material for 1 kg of finished product.
 * APIs: GET /products?include=recipe, GET /recipes?product_id=, GET /recipes/:id, POST /products, POST /recipes, PUT /recipes/:id,
 *       DELETE /products/:id?with_recipe=true, GET /materials
 * ===================================================================================================== */
const TINTS = ['#B8261A', '#A8670A', '#0F7B63', '#6D4FA3', '#2459C9', '#0E7490'];
const tint = (id) => TINTS[Number(id) % TINTS.length];
const norm = (t) => String(t || '').trim().replace(/\s+/g, ' ');
const usable = (m) => m.unit === 'KG' || m.unit === 'GRAM'; // materials a recipe can use
const same = (a, b) => norm(a).toLowerCase() === norm(b).toLowerCase();
const SHOW = 8; // ingredient chips shown on a product card
const PAL = { filter: COLORS.info, filterSoft: COLORS.infoBg, roast: COLORS.accentDeep, roastSoft: COLORS.accentSoft, partner: '#0E7490', blend: '#6D4FA3',
  line: COLORS.border, ink: COLORS.text, mute: COLORS.grey, bg: COLORS.surface2 };

// processes a material can go through. Every box is independent: the material goes through the ticked processes only, nothing is added or ticked automatically
const STEPS = [
  { key: 'F', label: 'Filtering', icon: 'filter-variant', c: PAL.filter },
  { key: 'R', label: 'Roasting', icon: 'fire', c: PAL.roast },
  { key: 'G', label: 'Grinding', icon: 'grain', c: PAL.partner },
  { key: 'B', label: 'Blending', icon: 'blender', c: PAL.blend },
  { key: 'P', label: 'Packing', icon: 'package-variant-closed', c: PAL.mute },
];
// selected processes -> the fields the backend keeps (null = nothing ticked)
const deriveFR = (st) => {
  if (!st.F && !st.R && !st.G && !st.B && !st.P) return null;
  return { filter: !!st.F, roast: st.R ? 'ROAST_ONLY' : (st.F && !st.G && !st.B ? 'FILTER_ONLY' : null), blend: !!st.B };
};
// saved recipe line -> selected processes (the backend sends `flow`; old lines get it derived there)
const stepsFrom = (flow) => ({ F: !!flow.F, R: !!flow.R, G: !!flow.G, B: !!flow.B, P: !!flow.P });
const stepsText = (st) => [st.F && 'Filtering', st.R && 'Roasting', st.G && 'Grinding', st.B && 'Blending', st.P && 'Packing'].filter(Boolean).join(', ') || 'Select processes';
const pathOf = (st) => [st.F && 'Filtering', st.R && 'Roasting', st.G && 'Grinding', st.B && 'Blending', st.P && 'Packing'].filter(Boolean).join(' → ');
const PROC_W = 420; // width of the Processes column

export default function IngredientListScreen() {
  const { can } = useAuth();
  const { toast } = useUi();
  const { width: winW, height: winH } = useLayout();
  const navigation = useNavigation();
  const canCreate = can('recipe', 'create');
  const canEdit = can('recipe', 'edit');
  const canDelete = can('product', 'delete') && can('recipe', 'delete'); // deleting removes the product AND its recipe
  const canNewProduct = can('product', 'create');

  /* ---------- product list ---------- */
  const [q, setQ] = useState('');
  const dq = useDebounce(q, 350);
  const list = usePagedList('/products', { search: dq || undefined, active: 'true', include: 'recipe' });
  const first = useRef(true);
  useFocusEffect(useCallback(() => { if (first.current) { first.current = false; return; } list.silentReload(); }, [list.silentReload])); // eslint-disable-line

  /* ---------- recipe history drawer ---------- */
  const [hist, setHist] = useState(null);   // product whose history is open
  const [rev, setRev] = useState(0);        // bumped after a save so an open drawer reloads

  /* ---------- delete product (with its whole recipe) ---------- */
  const [del, setDel] = useState(null);
  const [delBusy, setDelBusy] = useState(false);
  const removeProduct = async () => {
    setDelBusy(true);
    try { await api.delete(`/products/${del.id}`, { params: { with_recipe: 'true' } }); toast('Product deleted'); list.silentReload(); }
    catch (e) { toast(errMsg(e)); }
    setDel(null); setDelBusy(false);
  };

  /* ---------- popup ---------- */
  const [modal, setModal] = useState(false);
  const [presetProduct, setPresetProduct] = useState(null);
  const [pname, setPname] = useState('');          // product name typed (or fixed when opened from a card)
  const [rec, setRec] = useState(null);            // current (latest) recipe of the chosen product
  const [loadingRec, setLoadingRec] = useState(false);
  const [items, setItems] = useState([]);          // [{ material_id, name, filter, roast, blend, steps, roast0, rtouched, qty }]
  const [txt, setTxt] = useState('');
  const [materials, setMaterials] = useState([]);  // all active materials [{ id, name, unit, stock }]
  const [matsLoaded, setMatsLoaded] = useState(false);
  const [openRow, setOpenRow] = useState(null);    // material whose Processes dropdown is open
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);

  const products = useOptions('/products', { active: 'true' }, (p) => ({ value: p.id, label: p.product_name }), modal);
  const matched = presetProduct ? products.find((p) => p.value === presetProduct) : products.find((p) => same(p.label, pname));
  const productId = matched ? matched.value : null;   // null = a new product (created on save)
  const productName = matched ? matched.label : norm(pname);

  const open = (p) => {
    setPresetProduct(p ? p.id : null); setPname(p ? p.product_name : '');
    setRec(null); setItems([]); setTxt(''); setErrs({}); setBusy(false); setOpenRow(null);
    setModal(true);
  };
  const close = () => { if (!busy) setModal(false); };

  // all active materials, for suggestions and duplicate checks
  useEffect(() => {
    if (!modal) return undefined;
    let live = true;
    setMatsLoaded(false);
    (async () => {
      try {
        const d = (await api.get('/materials', { params: { active: 'true', limit: 100 } })).data.data;
        if (live) setMaterials((d.items || d).map((m) => ({ id: m.id, name: m.material_name, unit: m.unit, stock: Number(m.current_stock) || 0 })));
      } catch (e) { /* suggestions are optional */ }
      if (live) setMatsLoaded(true);
    })();
    return () => { live = false; };
  }, [modal]);

  // when a product is chosen, load its existing ingredients (with their processing)
  useEffect(() => {
    setRec(null); setItems([]); setTxt(''); setLoadingRec(false);
    if (!modal || !productId) return undefined;
    let live = true;
    setLoadingRec(true);
    (async () => {
      try {
        const l = (await api.get('/recipes', { params: { product_id: productId, limit: 20 } })).data.data.items || [];
        if (l.length) { // newest version first
          const full = (await api.get(`/recipes/${l[0].id}`)).data.data;
          if (live) {
            setRec(full);
            setItems(full.ingredients.map((i) => {
              const r = roastOf(i);
              const old = r === 'ROAST_PARTNER';   // partner roasting was removed: such materials roast alone
              const roast = old ? 'ROAST_ONLY' : r;
            const steps = stepsFrom(i.flow || { F: filterOf(i), R: !!roast && roast !== 'FILTER_ONLY', G: roast !== 'FILTER_ONLY', B: Number(i.needs_blending) !== 0, P: !!Number(i.needs_packing) });
              return { material_id: i.material_id, name: i.material_name, filter: filterOf(i), roast, blend: steps.B, steps,
                roast0: i.roast_type || null, rtouched: old, qty: Number(i.quantity_kg) ? String(Number(i.quantity_kg)) : '' };
            }));
          }
        }
      } catch (e) { if (live) setErrs({ top: errMsg(e) }); }
      if (live) setLoadingRec(false);
    })();
    return () => { live = false; };
  }, [productId, modal]); // eslint-disable-line

  const pick = (m) => {
    if (!usable(m)) { setErrs((e) => ({ ...e, list: `${m.name} is in ${m.unit}. Only GRAM or KG materials can be used in a recipe.` })); return; }
    if (items.some((i) => i.material_id === m.id)) return;
    // new material starts with nothing ticked: choose its processes in the dropdown
    setItems((l) => [...l, { material_id: m.id, name: m.name, filter: false, roast: null, blend: false, steps: { F: false, R: false, G: false, B: false, P: false }, roast0: null, rtouched: true, qty: '' }]);
    setOpenRow(m.id);
    setErrs((e) => ({ ...e, list: '' }));
  };
  // tick / untick one process of a material. Each box is independent (no automatic ticking)
  const toggleStep = (k, key) => setItems((l) => l.map((x, j) => {
    if (j !== k) return x;
    const steps = { ...x.steps, [key]: !x.steps[key] };
    return { ...x, steps, ...(deriveFR(steps) || { filter: false, roast: null, blend: false }), rtouched: true };
  }));
 // kg of the material for 1 kg of finished product (saved with the recipe only, not used anywhere else)
  const setQty = (k, t) => setItems((l) => l.map((x, j) => (j === k ? { ...x, qty: t.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1') } : x)));
  const drop = (i) => { setItems((l) => l.filter((_, k) => k !== i)); setErrs((e) => ({ ...e, list: '' })); };

  // every active material of Material Master that has stock and is not yet in this product
  const available = useMemo(() => {
    const k = norm(txt).toLowerCase();
    return materials
      .filter((m) => m.stock > 0 && !items.some((i) => i.material_id === m.id) && (!k || m.name.toLowerCase().includes(k)))
      .sort((a, b) => (usable(a) ? 0 : 1) - (usable(b) ? 0 : 1));
  }, [materials, items, txt]);
  const total = materials.filter((m) => m.stock > 0).length; // materials that have stock
  const goStock = () => { setModal(false); navigation.navigate('StockList'); };

  const save = async () => {
    const e = {};
    const bad = items.find((x) => !deriveFR(x.steps));
    if (!norm(pname) && !productId) e.product = 'Enter the product name';
    else if (!items.length) e.list = 'Add at least one ingredient';
else if (bad) e.list = `Select at least one process for ${bad.name}`;
      else if (!productId && !canNewProduct) e.product = 'This product does not exist and you cannot add new products. Ask an admin.';
    setErrs(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      // 0) new product: create it with just the name (size + MRP come later in Product & MRP)
      let pid = productId;
      if (!pid) {
        const name = norm(pname);
        // look in EVERY product (all types, active and inactive): the list above shows only active Manufactured ones
        const found = (await api.get('/products', { params: { search: name, limit: 100, type: 'ALL' } })).data.data.items || [];
        const hit = found.find((x) => same(x.product_name, name));
        if (hit && hit.product_type && hit.product_type !== 'MANUFACTURED') {
          const kind = hit.product_type === 'JOB_WORK' ? 'Job Work' : 'Bought-out';
          setErrs({ product: `${hit.product_name} is already a ${kind} product (Product & MRP). Recipes are only for manufactured products. Use another name.` });
          setBusy(false); return;
        }
        if (hit && hit.is_active === false) {
          // the product exists but was made inactive: switch it on again and use it
          await api.put(`/products/${hit.id}`, { product_name: hit.product_name, category: hit.category || null, is_active: true });
        }
        pid = hit ? hit.id : (await api.post('/products', { product_name: name, packs: [] })).data.data.id;
      }
      // 1) save the ingredient list; the selected processes are turned into the fields the backend knows
      const next = items.map((x) => ({ ...x, ...deriveFR(x.steps) }));
      const body = { ingredients: next.map((x) => ({ material_id: x.material_id, process_type: processOf(x.filter, x.roast), needs_filtering: !!x.steps.F,
        quantity_kg: x.qty === '' || x.qty === undefined ? 0 : x.qty,
        roast_type: x.roast,
        needs_blending: !!x.steps.B, needs_roasting: !!x.steps.R, needs_grinding: !!x.steps.G, needs_packing: !!x.steps.P })) };
      if (rec) await api.put(`/recipes/${rec.id}`, body);
      else await api.post('/recipes', { product_id: pid, ...body });
      toast(productId ? 'Ingredients saved' : 'Recipe saved');
      setModal(false); list.silentReload(); setRev((x) => x + 1);
    } catch (x) {
      const m = x.response ? errMsg(x) : x.message;
      if (x.response && x.response.status === 409 && /no changes/i.test(m)) { toast('No changes to save'); setModal(false); }
      else setErrs({ top: m });
    }
    setBusy(false);
  };

  /* ---------- layout ---------- */
  const xl = winW >= 1200;
  const popW = xl ? 1400 : winW >= 900 ? 860 : 560;
  const listH = Math.max(330, Math.round(winH * (xl ? 0.5 : 0.42)));
  const table = winW >= 900;   // wide screens: ingredient table; small screens: stacked rows

  const ingChips = (p) => {
    const r = p.current_recipe;
    const ing = r ? r.ingredients : [];
    if (!r) return <Text style={s.none}>No ingredients yet</Text>;
    return (
      <View style={s.chips}>
        {ing.slice(0, SHOW).map((m, k) => (
          <View key={m.id || k} style={s.chip}>
            <Text style={s.chipText} numberOfLines={1}>{m.material_name}</Text>
            <Text style={s.chipProc} numberOfLines={1}>{modeShort(m)}</Text>
          </View>
        ))}
        {ing.length > SHOW && <View style={[s.chip, s.chipMore]}><Text style={[s.chipText, { color: COLORS.primary }]}>{`+${ing.length - SHOW} more`}</Text></View>}
      </View>
    );
  };
  const actions = (p) => {
    const r = p.current_recipe;
    const allowed = r ? canEdit : canCreate;
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end' }}>
        {allowed && (
          <Pressable onPress={() => open(p)} accessibilityRole="button" style={({ hovered }) => [s.link, hovered && { backgroundColor: COLORS.primary100 }]}>
            <MCI name={r ? 'pencil-outline' : 'plus'} size={15} color={COLORS.primary} />
            <Text style={s.linkText}>{r ? 'Edit' : 'Add ingredients'}</Text>
          </Pressable>
        )}
        {!!r && (
          <Pressable onPress={() => setHist(p)} accessibilityRole="button" accessibilityLabel={`Recipe history of ${p.product_name}`}
            style={({ hovered }) => [s.histBtn, hovered && { backgroundColor: COLORS.greyBg }]}>
            <MCI name="history" size={17} color={COLORS.textSoft} />
          </Pressable>
        )}
        {canDelete && (
          <Pressable onPress={() => setDel(p)} accessibilityRole="button" accessibilityLabel={`Delete ${p.product_name}`}
            style={({ hovered }) => [s.delBtn, hovered && { backgroundColor: COLORS.dangerBg, borderColor: '#F5C9C3' }]}>
            <MCI name="trash-can-outline" size={17} color={COLORS.danger} />
          </Pressable>
        )}
      </View>
    );
  };
  const nIng = (p) => (p.current_recipe ? p.current_recipe.ingredients.length : 0);
  const columns = [
    { key: 'product_name', title: 'Product', flex: 1.3, render: (p) => <CellMain title={p.product_name} sub={p.product_code} letter={String(p.product_name).trim().charAt(0).toUpperCase()} color={tint(p.id)} /> },
    { key: 'ing', title: 'Ingredients', flex: 2.7, sort: nIng, render: ingChips },
    { key: 'status', title: 'Status', flex: 0.8, sort: nIng, render: (p) => <Badge tone={p.current_recipe ? 'ok' : 'warn'} text={p.current_recipe ? `${nIng(p)} added` : 'Pending'} /> },
    { key: 'act', title: '', flex: 1.5, align: 'right', sort: false, render: actions },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar icon="book-open-variant" title="Recipe Management" desc="Ingredients of each product, the processes each one goes through, and kg needed per 1 kg"
        search={q} onSearch={setQ} placeholder="Search products"
        addLabel="Add Recipe" onAdd={(canCreate || canEdit) ? () => open(null) : null} />
      <DataTable columns={columns} data={list.items} noun="product" total={list.total}
        loading={list.loading} error={list.error} onRetry={list.reload} refreshing={list.refreshing} onRefresh={list.refresh}
        onEndReached={list.loadMore} loadingMore={list.loadingMore} hasMore={list.hasMore} dimRow={() => false}
        emptyIcon="book-open-variant" emptyTitle={q ? 'No match' : 'No recipes yet'} emptyMessage={q ? 'Try another name.' : 'Press "Add Recipe" to add the first product and its ingredients.'}
        card={(p) => ({
          letter: String(p.product_name).trim().charAt(0).toUpperCase(), color: tint(p.id), title: p.product_name,
          subtitle: p.current_recipe ? `${p.product_code} · ${nIng(p)} ingredient${nIng(p) === 1 ? '' : 's'}` : p.product_code,
          right: <Badge tone={p.current_recipe ? 'ok' : 'warn'} text={p.current_recipe ? 'Added' : 'Pending'} />,
          meta: [ingChips(p)],
          badges: [<View key="a" style={{ flexDirection: 'row' }}>{actions(p)}</View>],
        })} />

      {/* ---------- Add / Edit ingredients popup ---------- */}
      <ModalShell visible={modal} onDismiss={close} busy={busy} icon="shaker-outline" maxWidth={popW}
        title={rec ? 'Edit Ingredients' : 'New Recipe'}
        subtitle={productName ? `Ingredients of ${productName}` : 'Product name and its ingredients'}
        footer={(
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={s.count}>{(productId || productName) ? `${items.length} ingredient${items.length === 1 ? '' : 's'}` : ''}</Text>
            <View style={{ flex: 1 }} />
            <Pressable onPress={close} disabled={busy} style={s.cancel}><Text style={s.cancelText}>Cancel</Text></Pressable>
            {!!productName && (rec ? canEdit : canCreate) && (
              <Pressable onPress={save} disabled={busy || loadingRec} style={({ hovered }) => [s.save, hovered && { backgroundColor: COLORS.primaryDark }, (busy || loadingRec) && { opacity: 0.6 }]}>
                {busy ? <ActivityIndicator size={16} color="#fff" /> : <MCI name="check" size={18} color="#fff" />}
                <Text style={s.saveText}>Save</Text>
              </Pressable>
            )}
          </View>
        )}>
        <View>
          {matsLoaded && total === 0 && (
            <View style={s.noStock}>
              <MCI name="alert-circle-outline" size={22} color={COLORS.warn} />
              <View style={{ flex: 1, marginLeft: 10 }}>
                <Text style={s.noStockTitle}>Add material stock first</Text>
                <Text style={s.noStockSub}>Only materials that have stock can be added to a recipe. Add stock in Material Stock and Tracking, then come back here.</Text>
                <Pressable onPress={goStock} accessibilityRole="button" style={({ hovered }) => [s.noStockBtn, hovered && { backgroundColor: COLORS.primaryDark }]}>
                  <MCI name="package-variant-closed" size={16} color="#fff" />
                  <Text style={s.noStockBtnText}>Go to Material Stock</Text>
                </Pressable>
              </View>
            </View>
          )}
          <FormField label="Product name *" value={pname} onChangeText={(t) => { setPname(t); setErrs((e) => ({ ...e, product: '', top: '' })); }}
            error={errs.product} disabled={!!presetProduct} maxLength={120} autoFocus={!presetProduct}
            hint={!presetProduct && norm(pname) ? (productId ? 'Product exists. Its ingredients are shown below.' : 'New product - it will be created when you save.') : undefined} />

          {!!productName && (
            <View style={{ marginTop: 6 }}>
              {loadingRec && <View style={{ padding: 20 }}><ActivityIndicator color={COLORS.primary} /></View>}

              {!loadingRec && (
                <>
                  <Text style={s.label}>INGREDIENTS OF THIS PRODUCT</Text>
                  {items.length === 0 ? (
                    <Text style={s.empty}>No ingredients yet. Tap the materials below to add them.</Text>
                  ) : (
                    <View style={{ marginTop: 10 }}>
                      <View style={s.legend}>
                        {[['Filtering', items.filter((x) => x.steps.F).length, PAL.filter], ['Roasting', items.filter((x) => x.steps.R).length, PAL.roast],
                          ['Grinding', items.filter((x) => x.steps.G).length, PAL.partner], ['Blending', items.filter((x) => x.steps.B).length, PAL.blend], ['Packing', items.filter((x) => x.steps.P).length, PAL.mute]].map(([l, n, col]) => (
                          <View key={l} style={s.lg}><View style={[s.lgDot, { backgroundColor: col }]} /><Text style={s.lgText}>{`${n} ${l}`}</Text></View>
                        ))}
                      </View>
                      {table && (
                        <View style={s.thead}>
                          <Text style={[s.th, { width: 30 }]}>#</Text>
                          <Text style={[s.th, { flex: 1 }]}>MATERIAL</Text>
                          <Text style={[s.th, { width: 120 }]}>KG PER 1 KG</Text>
                          <Text style={[s.th, { width: PROC_W }]}>PROCESSES</Text>
                          <View style={{ width: 34 }} />
                        </View>
                      )}
                      <ScrollView style={items.length > 8 ? { maxHeight: listH } : undefined} nestedScrollEnabled showsVerticalScrollIndicator={items.length > 8}>
                        {items.map((it, k) => {
                          const st = it.steps;
                          const okSteps = !!deriveFR(st);
const none = !st.F && !st.R && !st.G && !st.B && !st.P;
                          const accent = st.R ? PAL.roast : st.F ? PAL.filter : PAL.mute;
                          const accentSoft = st.R ? PAL.roastSoft : st.F ? PAL.filterSoft : PAL.bg;
                          const nameCell = (
                            <View style={s.tName}>
                              <View style={[s.nav, { backgroundColor: accentSoft }]}><Text style={[s.navText, { color: accent }]}>{String(it.name).trim().charAt(0).toUpperCase()}</Text></View>
                              <Text style={s.nname} numberOfLines={1}>{it.name}</Text>
                            </View>
                          );
                          const qtyCell = (
                            <View style={[s.qtyBox, table ? { width: 110, marginRight: 10 } : { width: 120, marginLeft: 8 }]}>
                              <TextInput value={it.qty || ''} onChangeText={(t) => setQty(k, t)} keyboardType="decimal-pad" placeholder="0.000"
                                placeholderTextColor={COLORS.greyLight} style={s.qtyInput} accessibilityLabel={`kg of ${it.name} for 1 kg of product`} />
                              <Text style={s.qtyUnit}>kg</Text>
                            </View>
                          );
                          const isOpen = openRow === it.material_id;
                          const procCell = (
                            <View style={table ? { width: PROC_W } : { flex: 1 }}>
                              <Pressable onPress={() => setOpenRow(isOpen ? null : it.material_id)} accessibilityRole="button" accessibilityLabel={`Processes of ${it.name}`}
                                style={({ hovered }) => [s.tFilt, (isOpen || hovered) && { borderColor: PAL.filter }, none && !isOpen && { borderColor: '#F5C9C3' }]}>
                                {none ? (
                                  <Text style={s.selPh}>Select processes</Text>
                                ) : (
                                  <View style={s.tags}>
                                    {STEPS.filter((o) => st[o.key]).map((o) => (
                                      <View key={o.key} style={[s.tag, { borderColor: o.c }]}>
                                        <View style={[s.tagDot, { backgroundColor: o.c }]} />
                                        <Text style={[s.tagText, { color: o.c }]}>{o.label}</Text>
                                      </View>
                                    ))}
                                  </View>
                                )}
                                <MCI name={isOpen ? 'chevron-up' : 'chevron-down'} size={20} color={PAL.mute} />
                              </Pressable>
                              {isOpen && (
                                <View style={s.drop}>
                                  <View style={s.dropGrid}>
                                    {STEPS.map((o) => {
                                      const on = !!st[o.key];
                                      return (
                                        <Pressable key={o.key} onPress={() => toggleStep(k, o.key)} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
                                          style={({ hovered }) => [s.dropRow, on && { backgroundColor: PAL.bg, borderColor: o.c }, hovered && !on && { backgroundColor: PAL.bg }]}>
                                          <MCI name={on ? 'checkbox-marked' : 'checkbox-blank-outline'} size={20} color={on ? o.c : PAL.mute} />
                                          <MCI name={o.icon} size={15} color={o.c} style={{ marginLeft: 8 }} />
                                          <Text style={[s.dropText, on && { color: PAL.ink }]}>{o.label}</Text>
                                        </Pressable>
                                      );
                                    })}
                                  </View>
                                  <Pressable onPress={() => setOpenRow(null)} style={({ hovered }) => [s.done, hovered && { backgroundColor: COLORS.primary100 }]}>
                                    <Text style={s.doneText}>Done</Text>
                                  </Pressable>
                                </View>
                              )}
                              <Text style={[s.flow, { color: none ? COLORS.danger : PAL.mute }]} numberOfLines={1}>
                                {none ? 'Tick the processes this material goes through' : pathOf(st)}
                              </Text>
                            </View>
                          );
                          const remove = <Pressable onPress={() => drop(k)} hitSlop={8} accessibilityLabel={`Remove ${it.name}`} style={s.nx}><MCI name="trash-can-outline" size={16} color={COLORS.danger} /></Pressable>;
                          return table ? (
                            <View key={it.material_id} style={[s.tr, k % 2 === 1 && { backgroundColor: COLORS.surface2 }, !okSteps && s.trWarn]}>
                              <Text style={[s.tIdx, { width: 30 }]}>{k + 1}</Text>
                              {nameCell}{qtyCell}{procCell}
                              <View style={{ width: 34, alignItems: 'flex-end' }}>{remove}</View>
                            </View>
                          ) : (
                            <View key={it.material_id} style={[s.trCard, !okSteps && s.trWarn]}>
                              <View style={{ flexDirection: 'row', alignItems: 'center' }}>{nameCell}{qtyCell}{remove}</View>
                              <View style={{ marginTop: 8 }}>{procCell}</View>
                            </View>
                          );
                        })}
                      </ScrollView>
                      <View style={s.foot}>
                        <MCI name="information-outline" size={16} color={PAL.mute} />
                        <Text style={s.footText}>{`Open PROCESSES and tick the steps each material goes through (order: Filtering → Roasting → Grinding → Blending → Packing). KG PER 1 KG is saved for reference only. Total: ${(Math.round(items.reduce((a, x) => a + (Number(x.qty) || 0), 0) * 1000) / 1000)} kg per kg.`}</Text>
                      </View>
                    </View>
                  )}
                  {!!errs.list && <Text style={s.error}>{errs.list}</Text>}

                  <View style={s.addBox}>
                    <Text style={s.label}>{`SELECT FROM MATERIALS (${total})`}</Text>
                    {total > 12 && (
                      <View style={s.find}>
                        <MCI name="magnify" size={18} color={COLORS.grey} />
                        <TextInput value={txt} onChangeText={setTxt} placeholder="Search materials..." placeholderTextColor={COLORS.greyLight} style={s.findInput} />
                        {!!txt && <Pressable onPress={() => setTxt('')} hitSlop={10}><MCI name="close-circle" size={16} color={COLORS.grey} /></Pressable>}
                      </View>
                    )}
                    {available.length > 0 ? (
                      <View style={s.chips}>
                        {available.map((m) => (
                          <Pressable key={m.id} onPress={() => pick(m)} style={({ hovered }) => [s.chip, usable(m) ? s.chipPick : s.chipOff, hovered && usable(m) && { backgroundColor: '#DCE6FB' }]}>
                            <MCI name={usable(m) ? 'plus' : 'block-helper'} size={usable(m) ? 13 : 11} color={usable(m) ? PAL.filter : COLORS.grey} />
                            <Text style={[s.chipText, { color: usable(m) ? PAL.filter : COLORS.grey, marginLeft: 4 }]} numberOfLines={1}>{usable(m) ? m.name : `${m.name} · ${m.unit}`}</Text>
                          </Pressable>
                        ))}
                      </View>
                    ) : (
                      <Text style={s.hint}>{!total ? 'No material has stock yet. Add material stock first.' : txt.trim() ? 'No matching material.' : 'All materials are added.'}</Text>
                    )}
                  </View>
                </>
              )}
            </View>
          )}
          {!!errs.top && <Text style={[s.error, { marginTop: 10 }]}>{errs.top}</Text>}
        </View>
      </ModalShell>

      <RecipeHistoryDrawer product={hist} visible={!!hist} onClose={() => setHist(null)} rev={rev} />

      <ConfirmDialog visible={!!del} busy={delBusy} title="Delete product?" confirmText="Delete"
        message={`${del?.product_name || 'This product'} and all its ingredients will be deleted completely. This cannot be undone. A product that is already used in a batch cannot be deleted.`}
        onConfirm={removeProduct} onCancel={() => { if (!delBusy) setDel(null); }} />
    </View>
  );
}

const s = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 2 },
  chip: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 8, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: 9, paddingVertical: 4, marginRight: 6, marginVertical: 3, maxWidth: '100%' },
  chipMore: { backgroundColor: COLORS.primarySoft, borderColor: COLORS.primary100 },
  chipOff: { backgroundColor: COLORS.greyBg, borderColor: COLORS.greyBg },
  chipPick: { backgroundColor: COLORS.infoBg, borderColor: '#C9D8F8' },
  chipText: { fontSize: 12.5, fontWeight: '700', color: COLORS.text },
  chipProc: { fontSize: 11.5, fontWeight: '500', color: COLORS.grey, marginLeft: 6 },
  thead: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.surface2, borderRadius: 8, borderWidth: 1, borderColor: COLORS.line, paddingVertical: 8, paddingHorizontal: 12, marginBottom: 6 },
  th: { fontSize: 11, fontWeight: '700', letterSpacing: 0.5, color: PAL.mute },
  tr: { flexDirection: 'row', alignItems: 'flex-start', backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: PAL.line, paddingVertical: 8, paddingHorizontal: 12 },
  trCard: { backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: PAL.line, padding: 10, marginBottom: 8 },
  trWarn: { backgroundColor: COLORS.warnBg, borderLeftWidth: 3, borderLeftColor: COLORS.warn },
  tIdx: { fontSize: 12.5, fontWeight: '700', color: COLORS.greyLight, paddingTop: 11 },
  tName: { flex: 1, minWidth: 0, minHeight: 40, flexDirection: 'row', alignItems: 'center', marginRight: 8 },
  nav: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  navText: { fontSize: 14, fontWeight: '900' },
  nname: { flex: 1, fontSize: 14.5, fontWeight: '900', color: PAL.ink },
  tFilt: { flexDirection: 'row', alignItems: 'center', minHeight: 40, borderRadius: 10, borderWidth: 1.5, borderColor: PAL.line, backgroundColor: '#fff', paddingHorizontal: 10, paddingVertical: 5 },
  dropGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 4 },
  done: { alignSelf: 'flex-end', marginTop: 6, height: 30, paddingHorizontal: 14, borderRadius: 8, backgroundColor: COLORS.primarySoft, justifyContent: 'center' },
  doneText: { fontSize: 13, fontWeight: '800', color: COLORS.primary },
  selPh: { flex: 1, fontSize: 13, fontWeight: '700', color: COLORS.danger },
  tags: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  tag: { flexDirection: 'row', alignItems: 'center', height: 24, paddingHorizontal: 8, borderRadius: 12, borderWidth: 1, backgroundColor: '#fff' },
  tagDot: { width: 6, height: 6, borderRadius: 3, marginRight: 5 },
  tagText: { fontSize: 11.5, fontWeight: '800' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pill: { flexDirection: 'row', alignItems: 'center', height: 32, paddingHorizontal: 10, borderRadius: 16, borderWidth: 1.5, borderColor: PAL.line, backgroundColor: '#fff' },
  pillText: { marginLeft: 5, fontSize: 12.5, fontWeight: '700' },
  flow: { fontSize: 11.5, fontWeight: '700', marginTop: 6 },
  foot: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 12, padding: 10, borderRadius: 10, backgroundColor: PAL.bg },
  footText: { flex: 1, marginLeft: 8, fontSize: 12.5, fontWeight: '500', color: COLORS.grey, lineHeight: 18 },
  drop: { backgroundColor: '#fff', borderWidth: 1, borderColor: PAL.line, borderRadius: 12, marginTop: 6, padding: 8, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
  dropRow: { flexDirection: 'row', alignItems: 'center', width: '48%', paddingVertical: 8, paddingHorizontal: 8, borderRadius: 8, borderWidth: 1, borderColor: 'transparent' },
  dropText: { marginLeft: 6, fontSize: 13.5, fontWeight: '700', color: COLORS.textSoft },
  qtyBox: { flexDirection: 'row', alignItems: 'center', height: 38, borderRadius: 10, borderWidth: 1.5, borderColor: PAL.line, backgroundColor: '#fff', paddingHorizontal: 8 },
  qtyInput: { flex: 1, minWidth: 0, fontSize: 14, fontWeight: '800', color: PAL.ink, height: 34, textAlign: 'right' },
  qtyUnit: { marginLeft: 4, fontSize: 12, fontWeight: '800', color: PAL.mute },
  nx: { marginTop: 5, width: 30, height: 30, borderRadius: 10, backgroundColor: COLORS.dangerBg, alignItems: 'center', justifyContent: 'center' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 10 },
  lg: { flexDirection: 'row', alignItems: 'center', backgroundColor: PAL.bg, borderRadius: 20, borderWidth: 1, borderColor: PAL.line, paddingHorizontal: 10, paddingVertical: 4, marginRight: 8, marginBottom: 4 },
  lgDot: { width: 8, height: 8, borderRadius: 4, marginRight: 6 },
  lgText: { fontSize: 11.5, fontWeight: '800', color: PAL.mute },
  none: { fontSize: 13, fontWeight: '500', color: COLORS.greyLight },
  link: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: 32, paddingHorizontal: 10, borderRadius: 8, backgroundColor: COLORS.primarySoft },
  linkText: { marginLeft: 6, fontSize: 13, fontWeight: '700', color: COLORS.primary },
  delBtn: { width: 32, height: 32, borderRadius: 8, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', marginLeft: 6 },
  histBtn: { width: 32, height: 32, borderRadius: 8, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', marginLeft: 6 },
  noStock: { flexDirection: 'row', backgroundColor: COLORS.warnBg, borderRadius: 12, padding: 12, marginBottom: 12, borderWidth: 1, borderColor: '#F6D7A8' },
  noStockTitle: { fontSize: 14.5, fontWeight: '900', color: COLORS.warn },
  noStockSub: { fontSize: 12.5, fontWeight: '600', color: COLORS.textSoft, marginTop: 3, lineHeight: 18 },
  noStockBtn: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', height: 36, paddingHorizontal: 14, borderRadius: 10, backgroundColor: COLORS.primary, marginTop: 10 },
  noStockBtnText: { marginLeft: 7, fontSize: 13, fontWeight: '800', color: '#fff' },
  error: { color: COLORS.danger, fontSize: 13, fontWeight: '700', marginTop: 8 },
  label: { fontSize: 11.5, fontWeight: '900', letterSpacing: 0.8, color: COLORS.grey, marginTop: 8 },
  empty: { fontSize: 13.5, fontWeight: '600', color: COLORS.grey, paddingVertical: 14 },
  addBox: { backgroundColor: COLORS.surface2, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: COLORS.border, marginTop: 12 },
  hint: { fontSize: 12.5, fontWeight: '500', color: COLORS.grey, marginTop: 12, lineHeight: 18 },
  find: { flexDirection: 'row', alignItems: 'center', height: 40, backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: 12, marginTop: 8 },
  findInput: { flex: 1, marginLeft: 8, fontSize: 14, fontWeight: '500', color: COLORS.text, height: 38, outlineStyle: 'none' },
  count: { fontSize: 14, fontWeight: '700', color: COLORS.ok },
  cancel: { height: 40, paddingHorizontal: 18, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, alignItems: 'center', justifyContent: 'center', marginRight: 10, backgroundColor: '#fff' },
  cancelText: { fontSize: 14, fontWeight: '700', color: COLORS.textSoft },
  save: { height: 40, paddingHorizontal: 18, borderRadius: 10, backgroundColor: COLORS.primary, flexDirection: 'row', alignItems: 'center' },
  saveText: { marginLeft: 8, fontSize: 14, fontWeight: '700', color: '#fff' },
});