import { useEffect, useState } from 'react';

// How many popups (ModalShell) are open right now. The floating "add" button hides while any is open.
let open = 0;
const subs = new Set();
const emit = () => subs.forEach((f) => f(open));

export function useModalOpenTracker(visible) {
  useEffect(() => {
    if (!visible) return undefined;
    open += 1; emit();
    return () => { open = Math.max(open - 1, 0); emit(); };
  }, [visible]);
}

export function useAnyModalOpen() {
  const [n, setN] = useState(open);
  useEffect(() => { subs.add(setN); return () => { subs.delete(setN); }; }, []);
  return n > 0;
}
