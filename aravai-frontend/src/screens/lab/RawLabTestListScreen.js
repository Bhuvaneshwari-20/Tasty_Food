import React from 'react';
import LabTestListScreen from './LabTestListScreen';

// Purchase > Raw Material Lab Test: the same lab test list, locked to raw material (purchase) tests.
export default function RawLabTestListScreen() {
  return <LabTestListScreen fixedStage="RAW_MATERIAL" />;
}