import { InjectionKey } from "vue";

class LocalStorage {
  async get<T>(key: string): Promise<T | null> {
    const val = sessionStorage.getItem(key);

    if (val) {
      return JSON.parse(val);
    }

    return null;
  }

  async set<T>(key: string, value: T): Promise<void> {
    sessionStorage.setItem(key, JSON.stringify(value));
  }

  async remove(key: string) {
    sessionStorage.removeItem(key);
  }
}

export const storageKey = Symbol("storage") as InjectionKey<LocalStorage>;

export { LocalStorage };
