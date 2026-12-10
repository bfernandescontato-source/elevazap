import type { SignalDataTypeMap, SignalDataSet } from "@whiskeysockets/baileys";

type KeyType = keyof SignalDataTypeMap;
type Values = Record<string, any>;
type Store = {
  get: (type: KeyType, ids: string[]) => PromiseLike<Values> | Values;
  set: (data: SignalDataSet) => PromiseLike<void> | void;
  clear?: () => PromiseLike<void> | void;
};

// Reserve the ordered operation on the first read. Writes seal pending batches
// synchronously, so reads on either side of a write never share a snapshot.
export function orderedKeyStore(store: Store, ordered: <T>(work: () => Promise<T>) => Promise<T>) {
  const pending = new Map<string, { ids: Set<string>; result: Promise<Values> }>();
  const sealReads = () => pending.clear();
  return {
    sealReads,
    get(type: KeyType, ids: string[]): Promise<Values> {
      if (!ids.length) return Promise.resolve({});
      let batch = pending.get(type);
      if (!batch) {
        const current = { ids: new Set<string>(), result: undefined as unknown as Promise<Values> };
        current.result = ordered(async () => {
          if (pending.get(type) === current) pending.delete(type);
          return store.get(type, [...current.ids]);
        });
        pending.set(type, current);
        batch = current;
      }
      ids.forEach(id => batch.ids.add(id));
      return batch.result.then(values => Object.fromEntries(ids.filter(id => values[id] !== undefined).map(id => [id, values[id]])));
    },
    set(data: SignalDataSet) {
      sealReads();
      return ordered(async () => { await store.set(data); });
    },
    clear() {
      sealReads();
      return ordered(async () => { await store.clear?.(); });
    }
  };
}
