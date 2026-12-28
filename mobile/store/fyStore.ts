import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { FinancialYear } from '@/types';
import { session } from '@/lib/session';

interface FYState {
  selectedFY: FinancialYear | null;
  allFYs: FinancialYear[];
  load: () => Promise<void>;
  setSelectedFY: (fy: FinancialYear) => void;
  setAllFYs: (fys: FinancialYear[]) => void;
  clearFY: () => Promise<void>;
}

export const useFYStore = create<FYState>((set) => ({
  selectedFY: null,
  allFYs: [],
  load: async () => {
    const stored = await AsyncStorage.getItem('selectedFY');
    if (!stored) return;
    const fy = JSON.parse(stored) as FinancialYear;
    session.financialYearId = fy.id;
    set({ selectedFY: fy });
  },
  setSelectedFY: (fy) => {
    session.financialYearId = fy.id;
    AsyncStorage.setItem('selectedFY', JSON.stringify(fy)).catch(() => undefined);
    set({ selectedFY: fy });
  },
  setAllFYs: (allFYs) => set({ allFYs }),
  clearFY: async () => {
    session.financialYearId = null;
    set({ selectedFY: null, allFYs: [] });
    await AsyncStorage.removeItem('selectedFY');
  },
}));
