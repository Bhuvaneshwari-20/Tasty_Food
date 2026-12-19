import React from 'react';
import LabTestListScreen from './LabTestListScreen';

// Purchase > Raw Material Lab Test: the same lab test list, locked to raw material (purchase) tests.
// route.params.test_id (from a notification) opens that test straight away.
export default function RawLabTestListScreen({ route }) {
  return <LabTestListScreen fixedStage="RAW_MATERIAL" route={route} />;
}