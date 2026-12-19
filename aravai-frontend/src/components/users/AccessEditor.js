import React, { useMemo } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import useLayout from '../../hooks/useLayout';
import { COLORS, FONT } from '../../theme';

const GOLD = COLORS.accentDeep;
const ACTION_ICON = { view: 'eye-outline', create: 'plus', edit: 'pencil-outline', delete: 'delete-outline', approve: 'check-decagram', reject: 'close-octagon-outline' };

// ---------- matrix helpers: {module: {view, create, edit, delete, approve}} ----------
export const modulesOf = (catalog) => catalog.groups.flatMap((g) => g.modules);

// same rules as the server (utils/accessCatalog.clean): any right gives View, and View of the modules it needs
export function normalise(catalog, mx) {
  const out = {};
  const mods = modulesOf(catalog);
  for (const m of mods) {
    const p = mx[m.module];
    if (!p) continue;
    const row = {};
    m.actions.forEach((a) => { if (p[a]) row[a] = true; });
    if (Object.keys(row).length) { row.view = true; out[m.module] = row; }
  }
  for (const mod of Object.keys(out)) {
    const m = mods.find((x) => x.module === mod);
    (m.needs || []).forEach((n) => { out[n] = { ...(out[n] || {}), view: true }; });
  }
  return out;
}

// union of several matrices (role quick-pick)
export const merge = (a, b) => {
  const out = JSON.parse(JSON.stringify(a || {}));
  Object.entries(b || {}).forEach(([mod, p]) => { out[mod] = { ...(out[mod] || {}) }; Object.keys(p).forEach((k) => { if (p[k]) out[mod][k] = true; }); });
  return out;
};

export function summaryOf(catalog, mx) {
  const groups = catalog.groups.map((g) => ({ title: g.title, n: g.modules.filter((m) => mx[m.module]?.view).length, of: g.modules.length })).filter((g) => g.n);
  const approvals = catalog.approvals.filter((a) => mx[a.module]?.approve).map((a) => a.label);
  return { groups, approvals, screens: groups.reduce((s, g) => s + g.n, 0) };
}

// is role matrix `r` fully inside `mx`? (chip shows as picked)
const contains = (mx, r) => Object.entries(r || {}).every(([mod, p]) => Object.keys(p).every((k) => !p[k] || mx[mod]?.[k]));

/* ======================================================================= */
// Full access editor.  value = matrix, onChange(matrix). readOnly shows the same layout without switches.
// roles: [{id, role_name, permissions}] -> "quick add" chips (union), only when editable.
export default function AccessEditor({ catalog, value, onChange, readOnly, roles }) {
  const { isPhone } = useLayout();
  const mx = value || {};
  const mods = useMemo(() => modulesOf(catalog), [catalog]);

  // which on-modules need each module (its View cannot be removed while they are on)
  const neededBy = useMemo(() => {
    const out = {};
    mods.forEach((m) => { if (mx[m.module]?.view) (m.needs || []).forEach((n) => { (out[n] = out[n] || []).push(m.label); }); });
    return out;
  }, [mx, mods]);

  const set = (next) => onChange && onChange(normalise(catalog, next));
  const toggle = (m, a) => {
    if (readOnly) return;
    const cur = { ...(mx[m.module] || {}) };
    const on = !cur[a];
    if (a === 'view' && !on) { if (neededBy[m.module]) return; const n = { ...mx }; delete n[m.module]; return set(n); }
    cur[a] = on;
    set({ ...mx, [m.module]: cur });
  };
  const groupLevel = (g, level) => {
    const n = { ...mx };
    g.modules.forEach((m) => {
      if (level === 'none') { if (!neededBy[m.module]) delete n[m.module]; else n[m.module] = { view: true }; }
      if (level === 'view') n[m.module] = { view: true };
      if (level === 'full') n[m.module] = Object.fromEntries(m.actions.map((a) => [a, true]));
    });
    set(n);
  };
  const levelOf = (g) => {
    const on = g.modules.filter((m) => mx[m.module]?.view);
    if (!on.length) return 'none';
    if (g.modules.every((m) => m.actions.every((a) => mx[m.module]?.[a]))) return 'full';
    if (on.length === g.modules.length && g.modules.every((m) => Object.keys(mx[m.module] || {}).length === 1)) return 'view';
    return 'some';
  };

  const sum = summaryOf(catalog, mx);

  return (
    <View>
      {/* what this gives, in one line */}
      <View style={s.summary}>
        <MCI name="shield-check-outline" size={20} color={COLORS.green} />
        <View style={{ flex: 1, marginLeft: 10 }}>
          <Text style={s.sumTitle}>{sum.screens ? `${sum.screens} screen${sum.screens === 1 ? '' : 's'} · ${sum.groups.map((g) => g.title).join(', ')}` : 'No access yet. The person will only see the Dashboard.'}</Text>
          <Text style={s.sumSub}>{sum.approvals.length ? `Can approve: ${sum.approvals.join(', ')}` : 'Cannot approve anything'}</Text>
        </View>
      </View>

      {/* quick add from roles */}
      {!readOnly && !!roles?.length && (
        <View style={{ marginBottom: 14 }}>
          <Text style={s.label}>QUICK ADD FROM ROLES  ·  tap one or more, then fine-tune below</Text>
          <View style={s.chips}>
            {roles.map((r) => {
              const on = Object.keys(r.permissions || {}).length > 0 && contains(mx, r.permissions);
              return (
                <Pressable key={r.id} onPress={() => set(merge(mx, r.permissions))} style={({ hovered }) => [s.chip, on && s.chipOn, hovered && !on && { backgroundColor: COLORS.primarySoft }]}>
                  <MCI name={on ? 'check-circle' : 'plus-circle-outline'} size={16} color={on ? '#fff' : COLORS.primary} />
                  <Text style={[s.chipText, on && { color: '#fff' }]}>{r.role_name}</Text>
                </Pressable>
              );
            })}
            <Pressable onPress={() => set({})} style={({ hovered }) => [s.chip, { borderColor: COLORS.border }, hovered && { backgroundColor: COLORS.greyBg }]}>
              <MCI name="eraser" size={16} color={COLORS.grey} />
              <Text style={[s.chipText, { color: COLORS.grey }]}>Clear all</Text>
            </Pressable>
          </View>
        </View>
      )}

      {catalog.groups.map((g) => {
        const lvl = levelOf(g);
        const on = g.modules.filter((m) => mx[m.module]?.view).length;
        return (
          <View key={g.key} style={[s.group, on > 0 && { borderColor: COLORS.primary100 }]}>
            <View style={[s.gHead, isPhone && { flexDirection: 'column', alignItems: 'flex-start' }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                <View style={[s.gIcon, on > 0 && { backgroundColor: COLORS.primary }]}><MCI name={g.icon} size={18} color={on > 0 ? '#fff' : COLORS.grey} /></View>
                <View>
                  <Text style={s.gTitle}>{g.title}</Text>
                  <Text style={s.gSub}>{on ? `${on} of ${g.modules.length} screens` : 'No access'}</Text>
                </View>
              </View>
              {!readOnly && (
                <View style={[s.seg, isPhone && { marginTop: 10 }]}>
                  {[['none', 'None'], ['view', 'View only'], ['full', 'Full']].map(([k, t]) => (
                    <Pressable key={k} onPress={() => groupLevel(g, k)} style={[s.segBtn, lvl === k && s.segOn]}>
                      <Text style={[s.segText, lvl === k && { color: '#fff' }]}>{t}</Text>
                    </Pressable>
                  ))}
                </View>
              )}
            </View>

            {g.modules.map((m) => {
              const p = mx[m.module] || {};
              const need = neededBy[m.module];
              const meaning = m.actions.filter((a) => m.labels?.[a]).map((a) => `${a === 'create' ? 'Add' : a[0].toUpperCase() + a.slice(1)} = ${m.labels[a]}`);
              const notes = [m.also && `View also opens ${m.also}`, ...meaning, need && `View needed by ${need.join(', ')}`].filter(Boolean);
              return (
                <View key={m.module} style={[s.row, isPhone && { flexDirection: 'column', alignItems: 'stretch' }]}>
                  <View style={{ flex: 1, minWidth: 0, paddingRight: 10 }}>
                    <Text style={[s.mLabel, !p.view && { color: COLORS.grey }]}>{m.label}</Text>
                    {!!notes.length && <Text style={s.mHint}>{notes.join('  ·  ')}</Text>}
                  </View>
                  <View style={[s.pills, isPhone && { marginTop: 8, justifyContent: 'flex-start', marginLeft: -6 }]}>
                    {m.actions.map((a) => {
                      const onA = !!p[a];
                      const isAp = a === 'approve';
                      const color = isAp ? GOLD : a === 'reject' ? COLORS.danger : COLORS.green;
                      const locked = a === 'view' && onA && !!need;
                      return (
                        <Pressable key={a} disabled={readOnly} onPress={() => toggle(m, a)} accessibilityRole="switch" accessibilityState={{ checked: onA }}
                          accessibilityLabel={`${m.label} ${a}`}
                          style={({ hovered }) => [s.pill, onA ? { backgroundColor: color, borderColor: color } : null, hovered && !readOnly && !onA && { borderColor: color }]}>
                          <MCI name={locked ? 'lock' : onA ? 'check' : ACTION_ICON[a]} size={14} color={onA ? '#fff' : COLORS.grey} />
                          <Text style={[s.pillText, onA && { color: '#fff' }]}>{(catalog.action_labels && catalog.action_labels[a]) || a}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              );
            })}
          </View>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  summary: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.greenBg, borderRadius: 12, padding: 12, marginBottom: 14, borderWidth: 1, borderColor: '#C2E2D7' },
  sumTitle: { fontWeight: '700', color: COLORS.text, fontSize: 13.5 },
  sumSub: { color: COLORS.textSoft, fontSize: 12.5, marginTop: 2, fontWeight: '500' },
  label: { fontSize: 11, fontWeight: '700', letterSpacing: 0.8, color: COLORS.grey, marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap' },
  chip: { flexDirection: 'row', alignItems: 'center', borderRadius: 17, borderWidth: 1, borderColor: COLORS.primary100, paddingHorizontal: 12, height: 34, marginRight: 8, marginBottom: 8, backgroundColor: '#fff' },
  chipOn: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  chipText: { marginLeft: 6, fontWeight: '700', color: COLORS.primary, fontSize: 13 },
  group: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, marginBottom: 12, overflow: 'hidden', backgroundColor: '#fff' },
  gHead: { flexDirection: 'row', alignItems: 'center', padding: 12, backgroundColor: COLORS.surface2, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  gIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: COLORS.greyBg, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  gTitle: { fontFamily: FONT.display, fontWeight: '800', color: COLORS.text, fontSize: 15 },
  gSub: { color: COLORS.grey, fontSize: 12, fontWeight: '500', marginTop: 1 },
  seg: { flexDirection: 'row', borderRadius: 9, borderWidth: 1, borderColor: COLORS.border, overflow: 'hidden', backgroundColor: '#fff' },
  segBtn: { paddingHorizontal: 12, paddingVertical: 7 },
  segOn: { backgroundColor: COLORS.text },
  segText: { fontWeight: '700', fontSize: 12.5, color: COLORS.textSoft },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  mLabel: { fontWeight: '700', color: COLORS.text, fontSize: 14 },
  mHint: { color: COLORS.grey, fontSize: 11.5, marginTop: 2, fontWeight: '500' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end' },
  pill: { flexDirection: 'row', alignItems: 'center', height: 30, borderRadius: 8, paddingHorizontal: 10, marginLeft: 6, marginVertical: 2, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff' },
  pillText: { marginLeft: 4, fontWeight: '700', fontSize: 12, color: COLORS.textSoft },
});
