import {
  configureStore,
  createSlice,
  type PayloadAction,
} from "@reduxjs/toolkit";
import { useSyncExternalStore } from "react";
type Prefs = { recent: string[]; compare: string[] };
let initial: Prefs = { recent: [], compare: [] };
try {
  const v = JSON.parse(localStorage.getItem("market-preferences") || "null");
  if (Array.isArray(v?.recent) && Array.isArray(v?.compare)) initial = v;
} catch {
  /* Use defaults when preferences are unavailable. */
}
const slice = createSlice({
  name: "market",
  initialState: initial,
  reducers: {
    view(s, a: PayloadAction<string>) {
      s.recent = [a.payload, ...s.recent.filter((v) => v !== a.payload)].slice(
        0,
        8,
      );
    },
    compare(s, a: PayloadAction<string>) {
      s.compare = s.compare.includes(a.payload)
        ? s.compare.filter((v) => v !== a.payload)
        : [...s.compare.slice(-3), a.payload];
    },
  },
});
export const prefs = configureStore({ reducer: slice.reducer });
prefs.subscribe(() =>
  localStorage.setItem("market-preferences", JSON.stringify(prefs.getState())),
);
export const actions = slice.actions;
export const usePrefs = () =>
  useSyncExternalStore(prefs.subscribe, prefs.getState);
