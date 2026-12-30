import { createContext, useCallback, useContext, useEffect, useId, useState, type ReactNode } from 'react';

const Report = createContext<((field: string, wrong: boolean) => void) | null>(null);
const HasErrors = createContext(false);

/** Knows whether any field inside it is marked wrong, so a Save button can say so when that field is scrolled away. */
export function FieldErrors({ children }: { children: ReactNode }) {
  const [wrong, setWrong] = useState<string[]>([]);
  const report = useCallback((field: string, isWrong: boolean) => {
    setWrong((all) => (all.includes(field) === isWrong ? all : isWrong ? [...all, field] : all.filter((f) => f !== field)));
  }, []);
  return <Report.Provider value={report}><HasErrors.Provider value={wrong.length > 0}>{children}</HasErrors.Provider></Report.Provider>;
}

export function useReportFieldError(isWrong: boolean) {
  const report = useContext(Report);
  const field = useId();
  useEffect(() => {
    if (!isWrong) return;
    report?.(field, true);
    return () => report?.(field, false);
  }, [report, field, isWrong]);
}

export const useHasFieldErrors = () => useContext(HasErrors);
