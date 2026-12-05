import { useEffect, useState } from "react";

/** A view setting remembered on this device. It is read after mount so the static HTML always renders the default first. */
export function usePref<T extends string | number | boolean>(key: string, initial: T, isValid: (value: unknown) => boolean): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(initial);
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw === null) return;
      const parsed: unknown = JSON.parse(raw);
      if (isValid(parsed)) setValue(parsed as T);
    } catch { /* ignore unreadable settings */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const save = (next: T) => {
    setValue(next);
    try { window.localStorage.setItem(key, JSON.stringify(next)); } catch { /* storage full or blocked */ }
  };
  return [value, save];
}
