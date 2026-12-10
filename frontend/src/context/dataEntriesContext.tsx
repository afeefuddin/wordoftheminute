import { createContext, JSX, onCleanup, useContext } from "solid-js";
import { createStore, reconcile } from "solid-js/store";

export interface DataEntry {
  key: string;
  value: number;
}

// How long to wait for the server to echo an optimistic word back before
// assuming it was rejected (profanity filter, already voted, ...) and rolling back.
const OPTIMISTIC_TIMEOUT_MS = 10_000;

const sortEntries = (entries: DataEntry[]) =>
  entries.sort((a, b) =>
    a.value === b.value ? b.key.localeCompare(a.key) : b.value - a.value
  );

// Mirrors the server's utils.CleanseWord so optimistic keys match server keys.
export const normalizeWord = (word: string) =>
  word.replace(/[^\p{L}]/gu, "").toLowerCase();

// Must match snapshotPrefix in the server's main.go.
const SNAPSHOT_PREFIX = "=";

// Parses the server's "word#count,word#count" wire format.
const parseCounts = (data: string) => {
  const counts = new Map<string, number>();
  for (const item of data.split(",")) {
    const [key, valueStr] = item.split("#");
    const value = parseInt(valueStr, 10);
    if (!key || isNaN(value)) continue;
    counts.set(key, (counts.get(key) ?? 0) + value);
  }
  return counts;
};

const DataEntryContext = createContext<{
  dataEntries: () => DataEntry[];
  applyServerMessage: (raw: string) => void;
  addOptimistic: (word: string) => void;
}>();

export const DataEntryProvider = (props: { children: JSX.Element }) => {
  // Rows are kept in a store and reconciled by key so each word keeps the same
  // object across updates. <For>/<TransitionGroup> track rows by identity; a
  // fresh object per update would play an exit + enter animation, showing the
  // word twice.
  const [entries, setEntries] = createStore<DataEntry[]>([]);
  const dataEntries = () => entries;
  const setDataEntries = (next: DataEntry[]) =>
    setEntries(reconcile(next, { key: "key" }));
  // Words we've shown locally but the server hasn't confirmed yet.
  const pending = new Map<string, ReturnType<typeof setTimeout>>();

  const applyDeltas = (deltas: Map<string, number>) => {
    if (deltas.size === 0) return;
    const next = dataEntries().map((e) => ({ ...e }));
    for (const [key, delta] of deltas) {
      if (delta === 0) continue;
      const existing = next.find((e) => e.key === key);
      if (existing) existing.value += delta;
      else if (delta > 0) next.push({ key, value: delta });
    }
    setDataEntries(sortEntries(next.filter((e) => e.value > 0)));
  };

  const clearPending = () => {
    pending.forEach((t) => clearTimeout(t));
    pending.clear();
  };

  const addOptimistic = (word: string) => {
    const key = normalizeWord(word);
    if (!key || pending.has(key)) return;
    pending.set(
      key,
      setTimeout(() => {
        pending.delete(key);
        applyDeltas(new Map([[key, -1]]));
      }, OPTIMISTIC_TIMEOUT_MS)
    );
    applyDeltas(new Map([[key, 1]]));
  };

  const applyServerMessage = (raw: string) => {
    const data = raw.replace(/"/g, "").trim();
    if (!data) return;

    if (data === "##") {
      clearPending();
      setDataEntries([]);
      return;
    }

    // A snapshot (sent on every (re)connect) replaces the list instead of
    // adding to it. Unconfirmed words stay on top until their echo arrives.
    if (data.startsWith(SNAPSHOT_PREFIX)) {
      const counts = parseCounts(data.slice(SNAPSHOT_PREFIX.length));
      for (const key of pending.keys()) {
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      setDataEntries(
        sortEntries(
          [...counts].map(([key, value]) => ({ key, value })).filter((e) => e.value > 0)
        )
      );
      return;
    }

    const deltas = parseCounts(data);

    // The server echo of an optimistic word was already counted locally:
    // consume one occurrence instead of counting it twice.
    for (const [key, timer] of pending) {
      const count = deltas.get(key);
      if (count) {
        clearTimeout(timer);
        pending.delete(key);
        deltas.set(key, count - 1);
      }
    }

    applyDeltas(deltas);
  };

  onCleanup(clearPending);

  return (
    <DataEntryContext.Provider
      value={{ dataEntries, applyServerMessage, addOptimistic }}
    >
      {props.children}
    </DataEntryContext.Provider>
  );
};

export const useDataEntry = () => {
  const context = useContext(DataEntryContext);
  if (!context) {
    throw new Error("No data entry context");
  }
  return context;
};
