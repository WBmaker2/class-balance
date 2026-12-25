import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  ApiKeyStorageScope,
  ColumnMapping,
  GradeBalanceSnapshot,
  SolverMode,
} from '../../types/classBalance';

const DB_NAME = 'class-balance-db';
const DB_VERSION = 1;
const STORE_SNAPSHOTS = 'snapshots';

const STORAGE_KEY_API = 'class_balance_gemini_api_key';
const STORAGE_KEY_API_SCOPE = 'class_balance_api_key_scope';
const STORAGE_KEY_MODE = 'class_balance_solver_mode';
const STORAGE_KEY_DEEP_OPT = 'class_balance_deep_opt';
const STORAGE_KEY_COLUMN_PRESET = 'class_balance_column_mapping_preset';

interface ClassBalanceDbSchema extends DBSchema {
  snapshots: {
    key: string;
    value: GradeBalanceSnapshot;
    indexes: { 'by-saved-at': string };
  };
}

let dbPromise: Promise<IDBPDatabase<ClassBalanceDbSchema>> | null = null;

function getDb(): Promise<IDBPDatabase<ClassBalanceDbSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<ClassBalanceDbSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        const store = db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'id' });
        store.createIndex('by-saved-at', 'savedAt');
      },
    });
  }
  return dbPromise;
}

export async function saveSnapshot(snapshot: GradeBalanceSnapshot): Promise<void> {
  const db = await getDb();
  await db.put(STORE_SNAPSHOTS, snapshot);
}

export async function listSnapshots(): Promise<GradeBalanceSnapshot[]> {
  try {
    const db = await getDb();
    const all = await db.getAllFromIndex(STORE_SNAPSHOTS, 'by-saved-at');
    return all.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  } catch {
    return [];
  }
}

export async function deleteSnapshot(id: string): Promise<void> {
  const db = await getDb();
  await db.delete(STORE_SNAPSHOTS, id);
}

export function loadSavedApiKeyScope(): ApiKeyStorageScope {
  try {
    const v = localStorage.getItem(STORAGE_KEY_API_SCOPE);
    return v === 'SESSION' ? 'SESSION' : 'LOCAL';
  } catch {
    return 'LOCAL';
  }
}

export function loadSavedApiKey(): string {
  try {
    const sessionKey = sessionStorage.getItem(STORAGE_KEY_API);
    if (sessionKey) return sessionKey;
    return localStorage.getItem(STORAGE_KEY_API) ?? '';
  } catch {
    return '';
  }
}

export function saveApiKey(key: string, scope: ApiKeyStorageScope = 'LOCAL'): void {
  try {
    const trimmed = key.trim();
    localStorage.setItem(STORAGE_KEY_API_SCOPE, scope);
    if (!trimmed) {
      localStorage.removeItem(STORAGE_KEY_API);
      sessionStorage.removeItem(STORAGE_KEY_API);
      return;
    }
    if (scope === 'SESSION') {
      sessionStorage.setItem(STORAGE_KEY_API, trimmed);
      localStorage.removeItem(STORAGE_KEY_API);
    } else {
      localStorage.setItem(STORAGE_KEY_API, trimmed);
      sessionStorage.removeItem(STORAGE_KEY_API);
    }
  } catch {
    // ignore storage errors
  }
}

export function loadSavedSolverMode(): SolverMode {
  try {
    const v = localStorage.getItem(STORAGE_KEY_MODE);
    return v === 'GEMINI' ? 'GEMINI' : 'OFFLINE';
  } catch {
    return 'OFFLINE';
  }
}

export function saveSolverMode(mode: SolverMode): void {
  try {
    localStorage.setItem(STORAGE_KEY_MODE, mode);
  } catch {
    // ignore
  }
}

export function loadSavedDeepOpt(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY_DEEP_OPT) === 'true';
  } catch {
    return false;
  }
}

export function saveDeepOpt(enabled: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY_DEEP_OPT, enabled ? 'true' : 'false');
  } catch {
    // ignore
  }
}

export function loadColumnMappingPreset(): ColumnMapping {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_COLUMN_PRESET);
    if (!raw) return {};
    return JSON.parse(raw) as ColumnMapping;
  } catch {
    return {};
  }
}

export function saveColumnMappingPreset(mapping: ColumnMapping): void {
  try {
    localStorage.setItem(STORAGE_KEY_COLUMN_PRESET, JSON.stringify(mapping));
  } catch {
    // ignore
  }
}
