import React, { useEffect, useState } from 'react';
import { View, Pressable } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api from '../../api';
import FormField from '../FormField';
import { Label } from '../FormBits';
import { COLORS } from '../../theme';

const split = (s) => String(s || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);

// Tick terms from the master. value = ticked terms, one per line.
export default function TermsPicker({ value, onChange, other, onOtherChange }) {
  const [list, setList] = useState([]);
  useEffect(() => {
    api.get('/terms').then((r) => setList((r.data.data || []).map((t) => t.term_text))).catch(() => setList([]));
  }, []);

  const picked = split(value);
  const toggle = (t) => onChange((picked.includes(t) ? picked.filter((x) => x !== t) : [...picked, t]).join('\n'));

  return (
    <View>
      <Label style={{ marginTop: 6 }}>TERMS & CONDITIONS</Label>
      {[...new Set([...list, ...picked])].map((t) => {
        const on = picked.includes(t);
        return (
          <Pressable key={t} onPress={() => toggle(t)} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
            style={{ flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 5 }}>
            <MCI name={on ? 'checkbox-marked' : 'checkbox-blank-outline'} size={20} color={on ? COLORS.primary : COLORS.grey} />
            <Text style={{ flex: 1, marginLeft: 8, fontSize: 13.5, color: on ? COLORS.text : COLORS.textSoft }}>{t}</Text>
          </Pressable>
        );
      })}
      <FormField label="Other terms (one per line)" value={other || ''} onChangeText={onOtherChange} multiline maxLength={5000} />
    </View>
  );
}