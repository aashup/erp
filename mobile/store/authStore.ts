import { create } from 'zustand';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { User } from '@/types';
import { clearDownloadedData } from '@/lib/db';
import { refreshOutbox } from '@/lib/outbox';
import { session } from '@/lib/session';
import { useFYStore } from './fyStore';

interface AuthState {
  user: User | null;
  /** False until the saved session has been read at start-up. */
  ready: boolean;
  isAuthenticated: boolean;
  loadAuth: () => Promise<void>;
  setAuth: (user: User, token: string) => Promise<void>;
  updateUser: (user: User) => Promise<void>;
  /** Clears the session and downloaded data. Documents waiting to be sent are kept. */
  logout: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  ready: false,
  isAuthenticated: false,

  loadAuth: async () => {
    try {
      const [token, storedUser] = await Promise.all([SecureStore.getItemAsync('token'), AsyncStorage.getItem('user')]);
      if (token && storedUser) {
        const user = JSON.parse(storedUser) as User;
        session.token = token;
        session.userId = user.id;
        await useFYStore.getState().load();
        await refreshOutbox();
        set({ user, isAuthenticated: true });
      }
    } finally {
      set({ ready: true });
    }
  },

  setAuth: async (user, token) => {
    // Start clean: the previous user may have been in another company
    await clearDownloadedData();
    await SecureStore.setItemAsync('token', token); // the token goes in the phone's keychain
    await AsyncStorage.setItem('user', JSON.stringify(user));
    session.token = token;
    session.userId = user.id;
    await refreshOutbox();
    set({ user, isAuthenticated: true });
  },

  updateUser: async (user) => {
    await AsyncStorage.setItem('user', JSON.stringify(user));
    set({ user });
  },

  logout: async () => {
    session.token = null;
    session.userId = null;
    set({ user: null, isAuthenticated: false });
    await useFYStore.getState().clearFY();
    await Promise.all([SecureStore.deleteItemAsync('token'), AsyncStorage.removeItem('user'), clearDownloadedData()]);
    await refreshOutbox();
  },
}));
