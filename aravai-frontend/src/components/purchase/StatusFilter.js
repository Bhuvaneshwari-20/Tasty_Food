import React from 'react';
import FilterChips from '../FilterChips';

// Status chips under the page header. groups: [{ value: 'A,B', label }] ; summary: { STATUS: count } from the list API
// exclude: summary keys that overlap the statuses (e.g. REEDIT, QC_*) and must not be added to "All"
export default function StatusFilter({ groups, summary, value, onChange, exclude = [] }) {
  const count = (v) => (v ? v.split(',').reduce((s, k) => s + Number(summary?.[k] || 0), 0)
    : Object.entries(summary || {}).filter(([k]) => !exclude.includes(k)).reduce((s, [, n]) => s + Number(n || 0), 0));
  return (
    <FilterChips value={value} onChange={onChange} style={{ marginTop: 12 }}
      options={groups.map((g) => ({ value: g.value, label: g.label, count: summary ? count(g.value) : undefined }))} />
  );
}
