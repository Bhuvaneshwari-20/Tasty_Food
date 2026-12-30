import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, ScrollView, Pressable, TextInput, StyleSheet } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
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
import RecipeLabTests, { emptyRecipeTests } from '../../components/RecipeLabTests';
import { filterOf, roastOf, processOf, modeShort } from '../../components/RecipeTimeline';
import PageToolbar from '../../components/PageToolbar';
import Badge from '../../components/Badge';
import DataTable, { CellMain } from '../../components/ui/DataTable';
import { COLORS } from '../../theme';

/* =====================================================================================================
 * Recipe Management (product-wise)
 *   The product is CREATED here (just the name). Its size + MRP are added later in Product & MRP.
 *   Every material of a product has process buttons ( Filtering, Roasting, Grinding, Blending, Packing).
 *   The material goes through the ticked processes ONLY. Nothing is ticked automatically and any combination is allowed (at least one must be ticked).
 *   Every change is saved as a new recipe version. KG PER 1 KG = kg of the material for 1 kg of finished product.
 * APIs: GET /products?include=recipe, GET /recipes?product_id=, GET /recipes/:id, POST /products, POST /recipes, PUT /recipes/:id,
 *       DELETE /products/:id?with_recipe=true, GET /materials
 * ===================================================================================================== */
const TINTS = ['#B8261A', '#A8670A', '#0F7B63', '#6D4FA3', '#2459C9', '#0E7490'];
const tint = (id) => TINTS[Number(id) % TINTS.length];
const norm = (t) => String(t || '').trim().replace(/\s+/g, ' ');
const usable = (m) => !m.unit || m.unit === 'KG' || m.unit === 'GRAM'; // materials a recipe can use (no unit yet = nothing received so far)
const same = (a, b) => norm(a).toLowerCase() === norm(b).toLowerCase();
const SHOW = 8; // ingredient chips shown on a product card
const PAL = { filter: COLORS.info, filterSoft: COLORS.infoBg, roast: COLORS.accentDeep, roastSoft: COLORS.accentSoft, partner: '#0E7490', blend: '#6D4FA3',
  line: COLORS.border, ink: COLORS.text, mute: COLORS.grey, bg: COLORS.surface2 };

// processes a material can go through. Every button is independent: the material goes through the ticked processes only, nothing is added or ticked automatically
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
  return { filter: !!st.F, roast: st.R ? 'ROAST_ONLY' : (st.F && !st.G && !st.B && st.P ? 'FILTER_ONLY' : null), blend: !!st.B };
};
// saved recipe line -> selected processes (the backend sends `flow`; old lines get it derived there)
const stepsFrom = (flow) => ({ F: !!flow.F, R: !!flow.R, G: !!flow.G, B: !!flow.B, P: !!flow.P });

export default function IngredientListScreen() {
  const { can } = useAuth();
  const { toast } = useUi();
  const { width: winW, height: winH, contentWidth } = useLayout();
  const navigation = useNavigation();
  const route = useRoute();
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
  const [fresh, setFresh] = useState(null);        // material added last: its kg box gets the cursor
  const [showLab, setShowLab] = useState(false);   // lab tests are folded until they are opened
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  const [labTests, setLabTests] = useState(emptyRecipeTests());   // production lab tests of this recipe
  const [labOrig, setLabOrig] = useState(null);                    // as saved (null = new recipe)
  const [labLoading, setLabLoading] = useState(false);

  const products = useOptions('/products', { active: 'true' }, (p) => ({ value: p.id, label: p.product_name }), modal);
  const matched = presetProduct ? products.find((p) => p.value === presetProduct) : products.find((p) => same(p.label, pname));
  const productId = matched ? matched.value : null;   // null = a new product (created on save)
  const productName = matched ? matched.label : norm(pname);

  const open = (p) => {
    setPresetProduct(p ? p.id : null); setPname(p ? p.product_name : '');
    setRec(null); setItems([]); setTxt(''); setErrs({}); setBusy(false); setFresh(null); setShowLab(false);
    setLabTests(emptyRecipeTests()); setLabOrig(null);
    setModal(true);
  };
  // opened from Product Preparation: only the recipe of that product, and back to that request when it is closed or saved
  const [page, setPage] = useState(false);   // true = the recipe fills this page (no popup), the product list is hidden
  const backTo = useRef(null);
  const leave = () => { setModal(false); setPage(false); if (backTo.current) { const rid = backTo.current; backTo.current = null; navigation.navigate('ProductionRequestDetail', { id: rid }); } };
  useFocusEffect(useCallback(() => () => { if (backTo.current) { backTo.current = null; setModal(false); setPage(false); } }, []));   // another menu was opened: the list is back next time
  const close = () => { if (!busy) leave(); };
  const { productId: askedId, productName: askedName, requestId: askedBy } = route.params || {};
  useEffect(() => {
    if (!askedId || !askedName) return;
    navigation.setParams({ productId: undefined, productName: undefined, requestId: undefined });   // once: a refresh shows the normal list
    open({ id: Number(askedId), product_name: String(askedName) });
    backTo.current = askedBy ? Number(askedBy) : null; setPage(true);
  }, [askedId, askedName, askedBy]); // eslint-disable-line react-hooks/exhaustive-deps

  // all active materials, for suggestions and duplicate checks
  useEffect(() => {
    if (!modal) return undefined;
    let live = true;
    setMatsLoaded(false);
    (async () => {
      try {
        // every page: the server gives at most 100 at a time
        let all = [];
        for (let page = 1, last = 1; page <= last; page += 1) {
          const d = (await api.get('/materials', { params: { active: 'true', limit: 100, page } })).data.data;
          all = all.concat(d.items || d); last = d.total_pages || 1;
        }
        if (live) setMaterials(all.filter((m) => String(m.material_type || '').toUpperCase() !== 'COVER').map((m) => ({ id: m.id, name: m.material_name, unit: m.unit, stock: Number(m.current_stock) || 0 })));
      } catch (e) { /* suggestions are optional */ }
      if (live) setMatsLoaded(true);
    })();
    return () => { live = false; };
  }, [modal]);

  // when a product is chosen, load its existing ingredients (with their processing)
  useEffect(() => {
    setRec(null); setItems([]); setTxt(''); setLoadingRec(false); setLabTests(emptyRecipeTests()); setLabOrig(null);
    if (!modal || !productId) return undefined;
    let live = true;
    setLoadingRec(true);
    (async () => {
      try {
        const l = (await api.get('/recipes', { params: { product_id: productId, limit: 20 } })).data.data.items || [];
        if (l.length) { // newest version first
          const full = (await api.get(`/recipes/${l[0].id}`)).data.data;
          if (live) {
            setLabLoading(true);
            api.get(`/recipes/${full.id}/lab-tests`).then((r) => {
              if (!live) return;
              const t = r.data.data.tests || {};
              const v = { ...emptyRecipeTests(), ...Object.fromEntries(Object.entries(t).map(([k, x]) => [k, !!x])) };
              setLabTests(v); setLabOrig(v);
            }).catch(() => {}).finally(() => { if (live) setLabLoading(false); });
            setRec(full);
            setItems(full.ingredients.map((i) => {
              const r = roastOf(i);
              const old = r === 'ROAST_PARTNER';   // partner roasting was removed: such materials roast alone
              const roast = old ? 'ROAST_ONLY' : r;
              const steps = stepsFrom(i.flow || { F: filterOf(i), R: !!roast && roast !== 'FILTER_ONLY', G: roast !== 'FILTER_ONLY', B: Number(i.needs_blending) !== 0, P: true });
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
    // new material starts with nothing ticked: choose its processes with the buttons
    setItems((l) => [...l, { material_id: m.id, name: m.name, filter: false, roast: null, blend: false, steps: { F: false, R: false, G: false, B: false, P: false }, roast0: null, rtouched: true, qty: '' }]);
    setFresh(m.id);
    setErrs((e) => ({ ...e, list: '' }));
  };
  // tick / untick one process of a material. Each box is independent (no automatic ticking)
  const clearErr = () => setErrs((e) => (e.list ? { ...e, list: '' } : e));
  const toggleStep = (k, key) => { clearErr(); setItems((l) => l.map((x, j) => {
    if (j !== k) return x;
    const steps = { ...x.steps, [key]: !x.steps[key] };
    return { ...x, steps, ...(deriveFR(steps) || { filter: false, roast: null, blend: false }), rtouched: true };
  })); };
  // the processes of one material for every material of the recipe
  const sameForAll = (k) => { clearErr(); setItems((l) => l.map((x) => { const steps = { ...l[k].steps }; return { ...x, steps, ...deriveFR(steps), rtouched: true }; })); };
  // kg of the material for 1 kg of finished product (used by Sales > Product Preparation to check ingredient stock)
  const setQty = (k, t) => setItems((l) => l.map((x, j) => (j === k ? { ...x, qty: t.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1') } : x)));
  const drop = (i) => { setItems((l) => l.filter((_, k) => k !== i)); setErrs((e) => ({ ...e, list: '' })); };

  // every active raw material of Material Master that is not yet in this product, also without stock (those with stock first)
  const available = useMemo(() => {
    const k = norm(txt).toLowerCase();
    return materials
      .filter((m) => !items.some((i) => i.material_id === m.id) && (!k || m.name.toLowerCase().includes(k)))
      .sort((a, b) => (usable(a) ? 0 : 1) - (usable(b) ? 0 : 1) || (a.stock > 0 ? 0 : 1) - (b.stock > 0 ? 0 : 1));
  }, [materials, items, txt]);
  const total = materials.length;
  const goMaterials = () => { backTo.current = null; setModal(false); setPage(false); navigation.navigate('MaterialList'); };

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
        const found = (await api.get('/products', { params: { search: name, limit: 100 } })).data.data.items || [];
        const hit = found.find((x) => same(x.product_name, name));
        pid = hit ? hit.id : (await api.post('/products', { product_name: name, packs: [] })).data.data.id;
      }
      // 1) save the ingredient list; the selected processes are turned into the fields the backend knows
      const next = items.map((x) => ({ ...x, ...deriveFR(x.steps) }));
      const body = { ingredients: next.map((x) => ({ material_id: x.material_id, process_type: processOf(x.filter, x.roast), needs_filtering: !!x.steps.F,
        quantity_kg: x.qty === '' || x.qty === undefined ? 0 : x.qty,
        roast_type: x.roast,
        needs_blending: !!x.steps.B, needs_roasting: !!x.steps.R, needs_grinding: !!x.steps.G, needs_packing: !!x.steps.P })) };
      let savedId = rec ? rec.id : null;
      let ingChanged = true;
      try {
        const r = rec ? await api.put(`/recipes/${rec.id}`, body) : await api.post('/recipes', { product_id: pid, ...body });
        savedId = r.data.data.id;   // a change makes a new recipe version: the lab tests are saved on that version
      } catch (x) {
        if (!(x.response && x.response.status === 409 && /no changes/i.test(errMsg(x)))) throw x;
        ingChanged = false;
      }
      const labChanged = !labOrig || Object.keys(labTests).some((k) => !!labTests[k] !== !!labOrig[k]);
      if (savedId && labChanged) await api.put(`/recipes/${savedId}/lab-tests`, { tests: labTests });
      toast(!ingChanged && !labChanged ? 'No changes to save' : !ingChanged ? 'Lab tests saved (new batches use them)' : (productId ? 'Ingredients saved' : 'Recipe saved'));
      list.silentReload(); setRev((x) => x + 1); leave();
    } catch (x) {
      setErrs({ top: x.response ? errMsg(x) : x.message });
    }
    setBusy(false);
  };

  /* ---------- layout ---------- */
  const xl = winW >= 1200;
  const popW = xl ? 1400 : winW >= 900 ? 860 : 560;
  const split = (page ? contentWidth : winW) >= 1000;   // materials on the left, ingredients on the right; smaller screens: one below the other
  const kgTotal = Math.round(items.reduce((a, x) => a + (Number(x.qty) || 0), 0) * 1000) / 1000;
  const noKg = items.filter((x) => !(Number(x.qty) > 0)).length;
  const stockOf = (id) => materials.find((m) => m.id === id);
  const mayEdit = rec ? canEdit : canCreate;
  const labCount = Object.values(labTests).filter(Boolean).length;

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
      {!page && <PageToolbar icon="book-open-variant" title="Recipe Management" desc="Ingredients of each product, the processes each one goes through, and kg needed per 1 kg"
        search={q} onSearch={setQ} placeholder="Search products"
        addLabel="Add Recipe" onAdd={(canCreate || canEdit) ? () => open(null) : null} />}
      {!page && <DataTable columns={columns} data={list.items} noun="product" total={list.total}
        loading={list.loading} error={list.error} onRetry={list.reload} refreshing={list.refreshing} onRefresh={list.refresh}
        onEndReached={list.loadMore} loadingMore={list.loadingMore} hasMore={list.hasMore} dimRow={() => false}
        emptyIcon="book-open-variant" emptyTitle={q ? 'No match' : 'No recipes yet'} emptyMessage={q ? 'Try another name.' : 'Press "Add Recipe" to add the first product and its ingredients.'}
        card={(p) => ({
          letter: String(p.product_name).trim().charAt(0).toUpperCase(), color: tint(p.id), title: p.product_name,
          subtitle: p.current_recipe ? `${p.product_code} · ${nIng(p)} ingredient${nIng(p) === 1 ? '' : 's'}` : p.product_code,
          right: <Badge tone={p.current_recipe ? 'ok' : 'warn'} text={p.current_recipe ? 'Added' : 'Pending'} />,
          meta: [ingChips(p)],
          badges: [<View key="a" style={{ flexDirection: 'row' }}>{actions(p)}</View>],
        })} />}

      {/* ---------- Add / Edit ingredients popup ---------- */}
      <ModalShell page={page} visible={modal} onDismiss={close} busy={busy} icon="shaker-outline" maxWidth={popW}
        title={presetProduct && productName ? `${productName} recipe` : rec ? 'Edit Recipe' : 'New Recipe'}
        subtitle="Tap the raw materials, type the kg, choose the processes"
        footer={(
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flex: 1, minWidth: 0, marginRight: 10 }}>
              {!!productName && <Text style={s.count}>{`${items.length} material${items.length === 1 ? '' : 's'} · ${kgTotal} kg`}</Text>}
              {!!productName && noKg > 0 && <Text style={s.countWarn} numberOfLines={1}>{`${noKg} without kg`}</Text>}
            </View>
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
                <Text style={s.noStockTitle}>Add raw materials first</Text>
                <Text style={s.noStockSub}>No raw material is in Material Master yet. Add them there, then come back here.</Text>
                <Pressable onPress={goMaterials} accessibilityRole="button" style={({ hovered }) => [s.noStockBtn, hovered && { backgroundColor: COLORS.primaryDark }]}>
                  <MCI name="package-variant-closed" size={16} color="#fff" />
                  <Text style={s.noStockBtnText}>Go to Material Master</Text>
                </Pressable>
              </View>
            </View>
          )}
          {!presetProduct && <FormField label="Product name *" value={pname} onChangeText={(t) => { setPname(t); setErrs((e) => ({ ...e, product: '', top: '' })); }}
            error={errs.product} maxLength={120} autoFocus
            hint={norm(pname) ? (productId ? 'Product exists. Its ingredients are shown below.' : 'New product - it will be created when you save.') : undefined} />}
          {!!presetProduct && !!errs.product && <Text style={s.error}>{errs.product}</Text>}

          {!!productName && (
            <View style={{ marginTop: 6 }}>
              {loadingRec && <View style={{ padding: 20 }}><ActivityIndicator color={COLORS.primary} /></View>}

              {!loadingRec && (
                <>
                  <View style={split ? { flexDirection: 'row', alignItems: 'flex-start' } : null}>
                    {/* ---------- 1. raw materials ---------- */}
                    <View style={[s.panel, split && { width: 330, marginRight: 14 }]}>
                      <Text style={s.step}>1. Tap the raw materials</Text>
                      <View style={s.find}>
                        <MCI name="magnify" size={20} color={COLORS.grey} />
                        <TextInput value={txt} onChangeText={setTxt} placeholder="Search material" placeholderTextColor={COLORS.grey} accessibilityLabel="Search material" style={s.findInput} />
                        {!!txt && <Pressable onPress={() => setTxt('')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear the search"><MCI name="close-circle" size={18} color={COLORS.grey} /></Pressable>}
                      </View>
                      <ScrollView style={{ maxHeight: split ? Math.max(320, Math.round(winH * 0.5)) : 230, marginTop: 8 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
                        {available.map((m) => (
                          <Pressable key={m.id} onPress={() => pick(m)} accessibilityRole="button" accessibilityLabel={`Add ${m.name}`} style={({ hovered, pressed }) => [s.mat, (hovered || pressed) && usable(m) && s.matOn, !usable(m) && { opacity: 0.55 }]}>
                            <MCI name={usable(m) ? 'plus-circle' : 'block-helper'} size={usable(m) ? 22 : 18} color={usable(m) ? COLORS.primary : COLORS.grey} />
                            <Text style={s.matT} numberOfLines={1}>{m.name}</Text>
                            <Text style={[s.matS, !(m.stock > 0) && { color: COLORS.warn }]}>{!usable(m) ? `In ${m.unit}` : m.stock > 0 ? `${m.stock.toLocaleString('en-IN', { maximumFractionDigits: 3 })} ${m.unit}` : 'No stock'}</Text>
                          </Pressable>
                        ))}
                        {!available.length && <Text style={s.empty}>{!matsLoaded ? 'Loading...' : !total ? 'No raw materials yet.' : txt.trim() ? 'No matching material.' : 'All materials are added.'}</Text>}
                      </ScrollView>
                    </View>

                    {/* ---------- 2. ingredients ---------- */}
                    <View style={[{ minWidth: 0 }, split ? { flex: 1 } : { marginTop: 14 }]}>
                      <Text style={s.step}>2. Kg and processes</Text>
                      <Text style={s.sub}>Kg = how much of the material is needed to make 1 kg of the finished product, with the loss in processing.</Text>
                      {!items.length && (
                        <View style={s.start}>
                          <MCI name="shaker-outline" size={36} color={COLORS.greyLight} />
                          <Text style={s.startT}>No materials added yet</Text>
                          <Text style={s.sub}>{`Tap a raw material ${split ? 'on the left' : 'above'} to add it here`}</Text>
                        </View>
                      )}
                      {items.map((it, k) => {
                        const st = it.steps; const okSteps = !!deriveFR(st); const okKg = Number(it.qty) > 0; const m = stockOf(it.material_id);
                        const differs = items.some((x) => STEPS.some((o) => !!x.steps[o.key] !== !!st[o.key]));
                        return (
                          <View key={it.material_id} style={[s.ing, okSteps && okKg && { borderColor: COLORS.green }]}>
                            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                              <View style={s.no}><Text style={s.noT}>{k + 1}</Text></View>
                              <View style={{ flex: 1, minWidth: 0, marginRight: 8 }}>
                                <Text style={s.ingT} numberOfLines={2}>{it.name}</Text>
                                {!!m && <Text style={[s.matS, { marginLeft: 0 }, !(m.stock > 0) && { color: COLORS.warn }]}>{m.stock > 0 ? `Stock ${m.stock.toLocaleString('en-IN', { maximumFractionDigits: 3 })} ${m.unit}` : 'No stock'}</Text>}
                              </View>
                              <View style={[s.qtyBox, !okKg && { borderColor: COLORS.warn, backgroundColor: COLORS.warnBg }]}>
                                <TextInput value={it.qty || ''} onChangeText={(t) => setQty(k, t)} editable={mayEdit} keyboardType="decimal-pad" selectTextOnFocus autoFocus={split && fresh === it.material_id} placeholder="0.000"
                                  placeholderTextColor={COLORS.greyLight} style={s.qtyInput} accessibilityLabel={`kg of ${it.name} for 1 kg of product`} />
                                <Text style={s.qtyUnit}>kg</Text>
                              </View>
                              {mayEdit && <Pressable onPress={() => drop(k)} hitSlop={6} accessibilityRole="button" accessibilityLabel={`Remove ${it.name}`} style={({ hovered }) => [s.nx, hovered && { backgroundColor: COLORS.dangerBg }]}><MCI name="trash-can-outline" size={19} color={COLORS.danger} /></Pressable>}
                            </View>
                            <View style={s.steps}>
                              {STEPS.map((o) => {
                                const on = !!st[o.key];
                                return (
                                  <Pressable key={o.key} onPress={() => toggleStep(k, o.key)} disabled={!mayEdit} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={`${o.label} for ${it.name}`}
                                    style={({ hovered }) => [s.stepBtn, hovered && { borderColor: o.c }, on && { backgroundColor: o.c, borderColor: o.c }]}>
                                    <MCI name={on ? 'check' : o.icon} size={16} color={on ? '#fff' : o.c} />
                                    <Text style={[s.stepT, on && { color: '#fff' }]}>{o.label}</Text>
                                  </Pressable>
                                );
                              })}
                              {mayEdit && okSteps && items.length > 1 && differs && (
                                <Pressable onPress={() => sameForAll(k)} accessibilityRole="button" accessibilityLabel={`Use the processes of ${it.name} for all materials`} style={s.all}><Text style={s.allT}>Same for all materials</Text></Pressable>
                              )}
                            </View>
                            {!okSteps && <Text style={s.need}>Choose at least one process</Text>}
                          </View>
                        );
                      })}
                      {!!errs.list && <Text style={s.error}>{errs.list}</Text>}
                    </View>
                  </View>

                  {/* ---------- 3. lab tests (folded) ---------- */}
                  <Pressable onPress={() => setShowLab((x) => !x)} accessibilityRole="button" accessibilityState={{ expanded: showLab }} accessibilityLabel="Lab tests of this recipe" style={({ hovered }) => [s.fold, hovered && { borderColor: COLORS.primary }]}>
                    <MCI name="flask-outline" size={22} color={COLORS.primary} />
                    <View style={{ flex: 1, minWidth: 0, marginLeft: 10 }}>
                      <Text style={[s.step, { marginBottom: 0 }]}>3. Lab tests</Text>
                      <Text style={s.sub}>{labLoading ? 'Loading...' : labCount ? `${labCount} selected` : 'None selected. Tap to choose.'}</Text>
                    </View>
                    <MCI name={showLab ? 'chevron-up' : 'chevron-down'} size={24} color={COLORS.grey} />
                  </Pressable>
                  {showLab && <RecipeLabTests value={labTests} onChange={setLabTests} loading={labLoading} disabled={!mayEdit} />}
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
  // popup
  step: { fontSize: 15.5, fontWeight: '800', color: COLORS.text, marginBottom: 4 },
  sub: { fontSize: 12.5, fontWeight: '500', color: COLORS.grey, lineHeight: 18 },
  panel: { backgroundColor: COLORS.surface2, borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, padding: 12 },
  find: { flexDirection: 'row', alignItems: 'center', height: 44, backgroundColor: '#fff', borderRadius: 11, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: 12, marginTop: 4 },
  findInput: { flex: 1, minWidth: 0, marginLeft: 8, fontSize: 14.5, fontWeight: '600', color: COLORS.text, height: 42, outlineStyle: 'none' },
  mat: { flexDirection: 'row', alignItems: 'center', minHeight: 44, borderWidth: 1, borderColor: COLORS.line, borderRadius: 10, backgroundColor: '#fff', paddingHorizontal: 11, marginBottom: 6 },
  matOn: { borderColor: COLORS.primary, backgroundColor: COLORS.primarySoft },
  matT: { flex: 1, minWidth: 0, marginLeft: 9, fontSize: 14.5, fontWeight: '700', color: COLORS.text },
  matS: { marginLeft: 8, fontSize: 12, fontWeight: '600', color: COLORS.grey },
  empty: { fontSize: 13.5, fontWeight: '600', color: COLORS.grey, paddingVertical: 16, textAlign: 'center' },
  start: { alignItems: 'center', borderWidth: 1.5, borderStyle: 'dashed', borderColor: COLORS.border, borderRadius: 14, paddingVertical: 34, paddingHorizontal: 16, marginTop: 10 },
  startT: { fontSize: 15, fontWeight: '800', color: COLORS.textSoft, marginTop: 8, marginBottom: 2 },
  ing: { borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 14, backgroundColor: '#fff', padding: 12, marginTop: 10 },
  no: { width: 30, height: 30, borderRadius: 9, backgroundColor: COLORS.greyBg, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  noT: { fontSize: 13.5, fontWeight: '800', color: COLORS.textSoft },
  ingT: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  qtyBox: { width: 126, height: 44, flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 11, backgroundColor: '#fff', paddingHorizontal: 10 },
  qtyInput: { flex: 1, minWidth: 0, height: 40, textAlign: 'right', fontSize: 16.5, fontWeight: '800', color: COLORS.text, outlineStyle: 'none' },
  qtyUnit: { marginLeft: 5, fontSize: 13, fontWeight: '700', color: COLORS.grey },
  nx: { width: 38, height: 38, borderRadius: 10, marginLeft: 6, alignItems: 'center', justifyContent: 'center' },
  steps: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginTop: 10, marginHorizontal: -3 },
  stepBtn: { flexDirection: 'row', alignItems: 'center', height: 38, margin: 3, paddingHorizontal: 12, borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 19, backgroundColor: '#fff' },
  stepT: { marginLeft: 6, fontSize: 13.5, fontWeight: '700', color: COLORS.textSoft },
  all: { height: 38, justifyContent: 'center', paddingHorizontal: 10, margin: 3 },
  allT: { fontSize: 13, fontWeight: '700', color: COLORS.primary, textDecorationLine: 'underline' },
  need: { fontSize: 12.5, fontWeight: '700', color: COLORS.danger, marginTop: 6 },
  fold: { flexDirection: 'row', alignItems: 'center', minHeight: 62, borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, backgroundColor: '#fff', paddingHorizontal: 14, paddingVertical: 10, marginTop: 14 },
  count: { fontSize: 14.5, fontWeight: '800', color: COLORS.green },
  countWarn: { fontSize: 12.5, fontWeight: '700', color: COLORS.warn },
  // list
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 2 },
  chip: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 8, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: 9, paddingVertical: 4, marginRight: 6, marginVertical: 3, maxWidth: '100%' },
  chipMore: { backgroundColor: COLORS.primarySoft, borderColor: COLORS.primary100 },
  chipText: { fontSize: 12.5, fontWeight: '700', color: COLORS.text },
  chipProc: { fontSize: 11.5, fontWeight: '500', color: COLORS.grey, marginLeft: 6 },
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
  cancel: { height: 40, paddingHorizontal: 18, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, alignItems: 'center', justifyContent: 'center', marginRight: 10, backgroundColor: '#fff' },
  cancelText: { fontSize: 14, fontWeight: '700', color: COLORS.textSoft },
  save: { height: 40, paddingHorizontal: 18, borderRadius: 10, backgroundColor: COLORS.primary, flexDirection: 'row', alignItems: 'center' },
  saveText: { marginLeft: 8, fontSize: 14, fontWeight: '700', color: '#fff' },
});