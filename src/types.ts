export type FieldType = 'text' | 'number' | 'rating' | 'date' | 'deadline' | 'select' | 'select-add' | 'checkbox';

export interface FieldDef {
  id: string;
  label: string;
  type: FieldType;
  options?: string[];
  required?: boolean;
  quick?: boolean;
  unit?: string;
  withTime?: boolean;
  placeholder?: string;
}

/** Per-category reminder settings. Synced with the category through couple encryption. */
export interface CategoryNotify {
  enabled: boolean;
  deadlineEnabled: boolean;
  deadlineDays: number[];
  deadlineTime: string;
  dailyEnabled: boolean;
  dailyTime: string;
  dailySkipIfRecorded: boolean;
  partnerUpdateEnabled: boolean;
}

export interface Category {
  id: string;
  name: string;
  icon: string;
  stamp?: string;
  color: string;
  secret: boolean;
  builtin?: string;
  sort: number;
  fields: FieldDef[];
  history?: boolean;
  /** private stays on this phone. Absent or shared leaves the device, encrypted. */
  sharing?: 'shared' | 'private';
  updatedAt?: number;
  notify?: CategoryNotify;
}

export type Value = string | number | boolean | string[];

export interface Entry {
  id: string;
  categoryId: string;
  createdAt: number;
  updatedAt: number;
  pinned: boolean;
  values: Record<string, Value>;
  authorId?: string;
  authorName?: string;
  completed?: boolean;
  /**
   * Day One diary only. True after the record was handed to the pipinote shortcut.
   * False when the person put it back to 未連携. Absent on every other category.
   */
  dayOneLinked?: boolean;
}

export interface StoredCategory {
  id: string;
  secret: boolean;
  sort: number;
  builtin?: string;
  name?: string;
  icon?: string;
  stamp?: string;
  color?: string;
  fields?: FieldDef[];
  history?: boolean;
  sharing?: 'shared' | 'private';
  updatedAt?: number;
  notify?: CategoryNotify;
  iv?: string;
  ct?: string;
}

export interface StoredEntry {
  id: string;
  categoryId: string;
  secret: boolean;
  createdAt: number;
  updatedAt: number;
  pinned?: boolean;
  values?: Record<string, Value>;
  authorId?: string;
  authorName?: string;
  completed?: boolean;
  dayOneLinked?: boolean;
  iv?: string;
  ct?: string;
}

export interface Account {
  id: string;
  service: string;
  userId: string;
  password: string;
  url: string;
  note: string;
  createdAt: number;
  updatedAt: number;
  /** Uploads ciphertext through couple sync. Absent on older rows means this device only. */
  shared?: boolean;
}

/** Whole payload is inside `iv`/`ct`. IndexedDB keeps only the id. */
export interface StoredAccount {
  id: string;
  iv: string;
  ct: string;
}

export interface Settings {
  v: 1;
  /**
   * Legacy PIN vault. Absent once the notebook opens without a PIN.
   * A present `localKeyB64` means migration already finished.
   */
  saltB64?: string;
  verifierB64?: string;
  iterations?: number;
  /** Raw AES-256 key for this device, base64. The phone lock is what keeps it private. */
  localKeyB64?: string;
  idleMs: number;
  hideLockMs: number;
  seeded: boolean;
}

export interface Lockout {
  fails: number;
  until: number;
}

export interface BackupPlain {
  magic: 'hibi-note';
  v: 1;
  exportedAt: number;
  prefs: { idleMs: number; hideLockMs: number };
  categories: Category[];
  entries: Entry[];
  /** Legacy account-backup section; imports convert it into the secret cat_accounts category. */
  accounts?: Account[];
}
