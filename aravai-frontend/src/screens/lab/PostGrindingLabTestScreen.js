// Production > Post Sensory Process: samples taken after Blending (moisture, sieve, bulk density, colour + product tests).
// Same sample list / test popup that used to sit in Lab Testing & QC > "Samples (3 stages)", locked to the POST_BLEND stage.
// After every required test is PASS and approved here, the batch gets its final approval here and moves to Packing.
import React, { useState } from 'react';
import { View, StyleSheet } from 'react-native';
import PageToolbar from '../../components/PageToolbar';
import { COLORS } from '../../theme';
import SamplePanel from './SamplePanel';
import ProcessExcelButtons from '../../components/lab/ProcessExcelButtons';

export default function PostGrindingLabTestScreen() {
  const [page, setPage] = useState(false);   // a sample is open as a full page: the title bar is hidden
  const [turn, setTurn] = useState(0);   // +1 after an Excel import: the sample list loads again
  return (
    <View style={s.wrap}>
      <View style={page && { display: 'none' }}>
      <PageToolbar icon="flask-outline" title="Post Sensory Process" desc="Take a sample after Blending, test it, give the final approval, then the batch moves to Packing"
        actions={<ProcessExcelButtons process="POST_SENSORY" onDone={() => setTurn((n) => n + 1)} />} />
      </View>
      <SamplePanel key={turn} fixedStage="POST_BLEND" onPage={setPage} />
    </View>
  );
}

const s = StyleSheet.create({ wrap: { flex: 1, backgroundColor: COLORS.bg } });