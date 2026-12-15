// Top bar button: export whatever this page is showing to PDF or Excel. Web only.
import React, { useEffect, useState } from 'react';
import { Platform, ScrollView, View } from 'react-native';
import { Button, Checkbox, Dialog, Portal, Text } from 'react-native-paper';
import api, { errMsg } from '../api';
import { pageSets, allRows, toSheet, sheetKeys, label as colLabel } from '../exportData';
import { storage } from '../storage';
import { downloadXlsx } from '../xlsx';
import { printSheets } from '../registerPrint';
import { COLORS } from '../theme';

export default function ExportButton({ title }) {
  const [sets, setSets] = useState(null);
  const [off, setOff] = useState({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [skip, setSkip] = useState({});   // table name -> fields left out of the file (remembered on this computer)
  const [open, setOpen] = useState(null); // table whose column list is open
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    Promise.resolve(storage.get('export.cols.header')).then((raw) => { if (raw) setSkip(JSON.parse(raw)); }).catch(() => undefined);
  }, []);
  if (Platform.OS !== 'web') return null;
  const toggleCol = (name, k) => {
    const cur = skip[name] || [];
    const next = { ...skip, [name]: cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k] };
    setSkip(next); Promise.resolve(storage.set('export.cols.header', JSON.stringify(next))).catch(() => undefined);
  };

  const run = async (kind) => {
    setBusy(true); setMsg('');
    try {
      const sheets = [];
      for (let i = 0; i < sets.length; i++) if (!off[i]) sheets.push(toSheet(sets[i].name, await allRows(api, sets[i]), skip[sets[i].name] || []));
      if (!sheets.length) setMsg('Select at least one table.');
      else {
        const file = `${title} ${new Date().toISOString().slice(0, 10)}`;
        if (kind === 'xlsx') downloadXlsx(file, sheets); else printSheets(file, title, sheets);
        setSets(null);
      }
    } catch (e) { setMsg(errMsg(e)); }
    setBusy(false);
  };

  return (
    <>
      <Button compact icon="download" textColor={COLORS.primary} onPress={() => { setOff({}); setMsg(''); setOpen(null); setSets(pageSets()); }}>Export</Button>
      <Portal>
        <Dialog visible={!!sets} onDismiss={() => setSets(null)} style={{ width: '90%', maxWidth: 460, alignSelf: 'center', maxHeight: '80%' }}>
          <Dialog.Title>Export {title}</Dialog.Title>
          <Dialog.Content>
            <ScrollView style={{ maxHeight: 320 }}>
              {(sets || []).map((t, i) => {
                const keys = sheetKeys(t.rows); const left = skip[t.name] || [];
                return (
                  <View key={i}>
                    <Checkbox.Item label={`${t.name} (${t.source.data.total && t.source.data.items ? t.source.data.total : t.rows.length})`}
                      status={off[i] ? 'unchecked' : 'checked'} onPress={() => setOff({ ...off, [i]: !off[i] })} />
                    {!off[i] && (
                      <Button compact icon={open === i ? 'chevron-up' : 'table-column'} textColor={COLORS.primary} style={{ alignSelf: 'flex-start', marginLeft: 40 }}
                        onPress={() => setOpen(open === i ? null : i)}>
                        {`Columns ${keys.filter((k) => !left.includes(k)).length}/${keys.length}`}
                      </Button>
                    )}
                    {!off[i] && open === i && keys.map((k) => (
                      <Checkbox.Item key={k} dense label={colLabel(k)} style={{ paddingLeft: 40 }}
                        status={left.includes(k) ? 'unchecked' : 'checked'} onPress={() => toggleCol(t.name, k)} />
                    ))}
                  </View>
                );
              })}
            </ScrollView>
            {sets && !sets.length && <Text>No data on this page yet. Refresh the page and try again.</Text>}
            {!!msg && <Text>{msg}</Text>}
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setSets(null)}>Close</Button>
            <Button mode="outlined" disabled={busy || !sets?.length} onPress={() => run('pdf')}>PDF</Button>
            <Button mode="contained" buttonColor={COLORS.primary} loading={busy} disabled={busy || !sets?.length} onPress={() => run('xlsx')}>Excel</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </>
  );
}
