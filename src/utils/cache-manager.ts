export interface CacheManager<T = unknown> {
  get(key: string): T | undefined;
  set(key: string, value: T): void;
  invalidate(key: string): void;
  invalidateAll(): void;
}

export function createCacheManager<T = unknown>(): CacheManager<T> {
  const store = new Map<string, T>();

  return {
    get(key: string): T | undefined {
      return store.get(key);
    },
    set(key: string, value: T): void {
      store.set(key, value);
    },
    invalidate(key: string): void {
      store.delete(key);
    },
    invalidateAll(): void {
      store.clear();
    },
  };
}
