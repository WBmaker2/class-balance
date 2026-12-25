import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadSavedApiKey, loadSavedApiKeyScope, saveApiKey } from '../services/storage/balanceDb';

const KEY = 'class_balance_gemini_api_key';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  };
}

let local: ReturnType<typeof createMemoryStorage>;
let session: ReturnType<typeof createMemoryStorage>;

beforeEach(() => {
  local = createMemoryStorage();
  session = createMemoryStorage();
  vi.stubGlobal('localStorage', local);
  vi.stubGlobal('sessionStorage', session);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Gemini API 키 저장', () => {
  it('저장 방식을 고르지 않으면 창을 닫을 때 지워지는 방식이 기본이다', () => {
    expect(loadSavedApiKeyScope()).toBe('SESSION');
    saveApiKey(' AIza-new ');
    expect(session.getItem(KEY)).toBe('AIza-new');
    expect(local.getItem(KEY)).toBeNull();
    expect(loadSavedApiKey()).toBe('AIza-new');
  });

  it('예전 기본값으로 localStorage에 남은 키는 현재 창으로 옮기고 지운다', () => {
    local.setItem(KEY, 'AIza-old');
    local.setItem('class_balance_api_key_scope', 'LOCAL');
    expect(loadSavedApiKeyScope()).toBe('SESSION');
    expect(loadSavedApiKey()).toBe('AIza-old');
    expect(local.getItem(KEY)).toBeNull();
    expect(session.getItem(KEY)).toBe('AIza-old');
  });

  it('계속 저장을 직접 고르면 localStorage에 유지한다', () => {
    saveApiKey('AIza-keep', 'LOCAL');
    expect(loadSavedApiKeyScope()).toBe('LOCAL');
    expect(loadSavedApiKey()).toBe('AIza-keep');
    expect(local.getItem(KEY)).toBe('AIza-keep');
    expect(session.getItem(KEY)).toBeNull();
  });
});
