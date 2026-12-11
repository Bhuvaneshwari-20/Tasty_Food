// src/screens/lab/SieveTimer.js : software timer only, it does not switch the sieve machine off
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Text, Button } from 'react-native-paper';
import FormField from '../../components/FormField';

const records = {};   // kept outside the component so closing the popup does not reset a running timer
const p2 = (n) => String(n).padStart(2, '0');
const stamp = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`; };

export default function SieveTimer({ id, data, onChange, locked }) {
  const [minutes, setMinutes] = useState('5');
  const [reason, setReason] = useState('');
  const [, setTick] = useState(0);
  const rec = records[id];
  const running = !!rec && !rec.end;
  const left = running ? Math.max(Math.ceil((rec.start + rec.ms - Date.now()) / 1000), 0) : 0;

  useEffect(() => {
    const h = setInterval(() => {
      const r = records[id];
      if (!r || locked) return;
      if (!r.end && Date.now() >= r.start + r.ms) { r.end = r.start + r.ms; r.why = ''; }
      if (r.end && data.timer_ended_at !== stamp(r.end)) {
        onChange({ timer_started_at: stamp(r.start), timer_ended_at: stamp(r.end), timer_stop_reason: r.why });
      }
      setTick((x) => x + 1);
    }, 500);
    return () => clearInterval(h);
  }, [id, locked, data.timer_ended_at, onChange]);

  const start = () => {
    const m = Number(minutes);
    if (!(m > 0)) return;
    records[id] = { start: Date.now(), ms: m * 60000 };
    setReason('');
    onChange({ timer_started_at: stamp(records[id].start), timer_ended_at: '', timer_stop_reason: '' });
    setTick((x) => x + 1);
  };
  const stop = () => { rec.end = Date.now(); rec.why = reason.trim(); setTick((x) => x + 1); };

  return (
    <View style={{ marginBottom: 10 }}>
      {running ? (
        <View>
          <Text style={{ fontSize: 28, fontWeight: '900' }}>{`${p2(Math.floor(left / 60))}:${p2(left % 60)}`}</Text>
          <FormField label="Reason to stop early" value={reason} onChangeText={setReason} maxLength={255} />
          <Button mode="outlined" disabled={!reason.trim()} onPress={stop}>Stop timer</Button>
        </View>
      ) : !locked && (
        <View>
          <FormField label="Sieve time (minutes)" numeric value={minutes} onChangeText={setMinutes} />
          <Button mode="outlined" icon="timer-outline" onPress={start}>Start timer</Button>
        </View>
      )}
      {!!data.timer_ended_at && (
        <Text style={{ fontWeight: '700' }}>{`Timer completed. Start ${data.timer_started_at}, end ${data.timer_ended_at}${data.timer_stop_reason ? `. Stopped early: ${data.timer_stop_reason}` : ''}`}</Text>
      )}
    </View>
  );
}