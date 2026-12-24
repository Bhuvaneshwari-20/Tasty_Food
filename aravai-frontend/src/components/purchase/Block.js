import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import Container from '../Container';
import FadeIn from '../FadeIn';
import useLayout from '../../hooks/useLayout';
import { DETAIL_W } from '../DetailLayout';
import { COLORS, SHADOW, VIEW } from '../../theme';

// White section card of detail / form pages (title + optional right-side actions)
export default function Block({ title, right, children, maxWidth = DETAIL_W, delay = 80, flush }) {
  const { pad } = useLayout();
  return (
    <Container maxWidth={maxWidth}>
      <FadeIn delay={delay} style={[s.card, SHADOW.sm, { marginHorizontal: pad }, flush && { padding: 0 }]}>
        {(!!title || !!right) && (
          <View style={[s.head, flush && { paddingHorizontal: 20, paddingTop: 16 }]}>
            <Text style={s.title}>{title}</Text>
            {!!right && <View style={s.right}>{right}</View>}
          </View>
        )}
        {children}
      </FadeIn>
    </Container>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: 16, marginBottom: 14, padding: 20, borderWidth: 1, borderColor: COLORS.border },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', marginBottom: 12 },
  title: { fontSize: 12, fontWeight: '800', letterSpacing: 0.8, color: VIEW.main, textTransform: 'uppercase' },
  right: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
});
