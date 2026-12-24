import React, { createContext, useContext, useState } from 'react';
import { View } from 'react-native';
import TopToast from './components/TopToast';

// App-wide toast ("coming soon" etc.) that works on web and phone
const Ctx = createContext({ toast: () => {} });
export const useUi = () => useContext(Ctx);

export function UiProvider({ children }) {
  const [msg, setMsg] = useState('');
  return (
    <Ctx.Provider value={{ toast: setMsg }}>
      <View style={{ flex: 1 }}>
        {children}
        <TopToast msg={msg} onDismiss={() => setMsg('')} />
      </View>
    </Ctx.Provider>
  );
}