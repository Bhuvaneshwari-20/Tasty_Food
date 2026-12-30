// Production > Moisture Test: moisture of the raw material after Batching (POST_BATCH stage), separate from Pre Sensory Process.
// Only materials with the Post-Batch Moisture flag ON appear here (server side). Filtering / Roasting is blocked until it is PASS and approved.
import React, { useState } from 'react';
import { View, StyleSheet } from 'react-native';
import PageToolbar from '../../components/PageToolbar';
import { COLORS } from '../../theme';
import SamplePanel from './SamplePanel';
import ProcessExcelButtons from '../../components/lab/ProcessExcelButtons';

export default function MoistureTestScreen() {
  const [page, setPage] = useState(false);   // a test is open as a full page: the title bar is hidden
  const [turn, setTurn] = useState(0);   // +1 after an Excel import: the sample list loads again
  return (
    <View style={s.wrap}>
      <View style={page && { display: 'none' }}>
      <PageToolbar icon="water-percent" title="Moisture Test" desc="Post-batch moisture of the raw material. Approve it before Filtering / Roasting. Purchase moisture is under Purchase > Raw Material Lab Test"
        actions={<ProcessExcelButtons process="MOISTURE" onDone={() => setTurn((n) => n + 1)} />} />
      </View>
      <SamplePanel key={turn} fixedStage="POST_BATCH" onPage={setPage} />
    </View>
  );
}

const s = StyleSheet.create({ wrap: { flex: 1, backgroundColor: COLORS.bg } });