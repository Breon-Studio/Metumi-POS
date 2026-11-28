"use client";
import { BRAND } from "@brand/brand";

/** Tiny IndexedDB key-value + queue store for the till. */

const DB_NAME = `${BRAND.storageKey}-pos`;
const KV = "kv";
const QUEUE = "queue";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(KV)) db.createObjectStore(KV);
      if (!db.objectStoreNames.contains(QUEUE)) db.createObjectStore(QUEUE, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
  });
}

export const kv = {
  get: <T,>(key: string) => run<T | undefined>(KV, "readonly", (s) => s.get(key) as IDBRequest<T | undefined>),
  set: (key: string, value: unknown) => run(KV, "readwrite", (s) => s.put(value, key)),
};

export type QueuedSale = { id: string; number: string; payload: unknown; queuedAt: string; lastError?: string; permanent?: boolean };

export const queue = {
  all: () => run<QueuedSale[]>(QUEUE, "readonly", (s) => s.getAll() as IDBRequest<QueuedSale[]>),
  put: (q: QueuedSale) => run(QUEUE, "readwrite", (s) => s.put(q)),
  remove: (id: string) => run(QUEUE, "readwrite", (s) => s.delete(id)),
};
