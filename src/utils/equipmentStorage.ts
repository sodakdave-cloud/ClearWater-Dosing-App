import { toSafeHttpUrl } from './sanitize';

export const EQUIPMENT_CONTRACTORS_OVERRIDE_KEY = 'equipment:contractors';
export const EQUIPMENT_CONTRACTORS_STORAGE_KEY = 'cw_equipment_contractors_v1';

export const CUSTOM_EQUIPMENT_OVERRIDE_KEY = 'equipment:custom-roster';
export const CUSTOM_EQUIPMENT_STORAGE_KEY = 'cw_custom_equipment_v1';

export const EQUIPMENT_RECEIPTS_OVERRIDE_KEY = 'equipment:receipts';
export const EQUIPMENT_RECEIPTS_STORAGE_KEY = 'cw_equipment_receipts_v1';

export const DEFAULT_EQUIPMENT_USERS: readonly string[] = ['Dave', 'Tim', 'Paul'];
const BUILTIN_USER_SET = new Set(DEFAULT_EQUIPMENT_USERS.map((u) => u.toLowerCase()));

export interface EquipmentContractor {
  name: string;
  contactName?: string;
  phone?: string;
}

export interface EquipmentReceipt {
  url?: string;
  dataUrl?: string;
  fileName?: string;
  mimeType?: string;
  uploadedAt?: string;
}

export type EquipmentReceiptMap = Record<string, EquipmentReceipt>;

export interface EquipmentRosterItem {
  id: string;
  system: string;
  brandModel: string;
  activeBadge?: boolean;
  serialSpecs: string;
  defaultPart: string;
  replacementPartsBold?: string;
  replacementPartsRest: string;
  baselineReplacedText?: string;
  isCustom?: boolean;
}

/**
 * Converts a raw phone number string into a safe `tel:` URI for one-tap auto-dialing.
 * Returns null if the input does not contain enough digits for a valid phone number.
 */
export function toTelHref(rawPhone: string | undefined | null): string | null {
  if (!rawPhone || typeof rawPhone !== 'string') return null;
  const trimmed = rawPhone.trim();
  if (!trimmed) return null;
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  return `tel:${hasPlus ? '+' : ''}${digits}`;
}

/**
 * Formats common 10-digit or 11-digit US numbers cleanly for display while preserving
 * international or extension formats as entered.
 */
export function formatPhoneDisplay(rawPhone: string | undefined | null): string {
  if (!rawPhone || typeof rawPhone !== 'string') return '';
  const trimmed = rawPhone.trim();
  if (!trimmed) return '';
  const digitsOnly = trimmed.replace(/\D/g, '');
  if (!/[a-zA-Z]/.test(trimmed)) {
    if (digitsOnly.length === 10) {
      return `(${digitsOnly.slice(0, 3)}) ${digitsOnly.slice(3, 6)}-${digitsOnly.slice(6)}`;
    }
    if (digitsOnly.length === 11 && digitsOnly.startsWith('1')) {
      return `+1 (${digitsOnly.slice(1, 4)}) ${digitsOnly.slice(4, 7)}-${digitsOnly.slice(7)}`;
    }
  }
  return trimmed;
}

/**
 * Normalizes saved contractors (backwards-compatible with legacy string[] entries
 * and structured { name, contactName, phone } objects).
 */
export function normalizeContractorList(raw: unknown): EquipmentContractor[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: EquipmentContractor[] = [];
  for (const item of raw) {
    let name = '';
    let contactName = '';
    let phone = '';

    if (typeof item === 'string') {
      name = item.trim().slice(0, 80);
    } else if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 80) : '';
      contactName =
        typeof obj.contactName === 'string' ? obj.contactName.trim().slice(0, 80) : '';
      phone = typeof obj.phone === 'string' ? obj.phone.trim().slice(0, 40) : '';
    }

    if (!name) continue;
    const key = name.toLowerCase();
    if (BUILTIN_USER_SET.has(key) || key === 'sandbox' || seen.has(key)) continue;
    seen.add(key);

    result.push({
      name,
      ...(contactName ? { contactName } : {}),
      ...(phone ? { phone: formatPhoneDisplay(phone) } : {}),
    });
  }
  return result;
}

export function loadCachedEquipmentContractors(): EquipmentContractor[] {
  try {
    const raw = window.localStorage.getItem(EQUIPMENT_CONTRACTORS_STORAGE_KEY);
    if (!raw) return [];
    return normalizeContractorList(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveCachedEquipmentContractors(list: EquipmentContractor[]): void {
  try {
    window.localStorage.setItem(
      EQUIPMENT_CONTRACTORS_STORAGE_KEY,
      JSON.stringify(normalizeContractorList(list))
    );
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function parseContractorsFromOverride(
  contentOverrides?: Record<string, string>
): EquipmentContractor[] | null {
  const raw = contentOverrides?.[EQUIPMENT_CONTRACTORS_OVERRIDE_KEY];
  if (!raw || typeof raw !== 'string') return null;
  try {
    return normalizeContractorList(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function normalizeCustomEquipmentList(raw: unknown): EquipmentRosterItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: EquipmentRosterItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id.trim().slice(0, 80) : '';
    const system = typeof obj.system === 'string' ? obj.system.trim().slice(0, 80) : '';
    const brandModel =
      typeof obj.brandModel === 'string' ? obj.brandModel.trim().slice(0, 100) : '';
    if (!id || !system || !brandModel || seen.has(id)) continue;
    seen.add(id);
    const serialSpecs =
      typeof obj.serialSpecs === 'string' ? obj.serialSpecs.trim().slice(0, 220) : '';
    const replacementPartsRest =
      typeof obj.replacementPartsRest === 'string'
        ? obj.replacementPartsRest.trim().slice(0, 180)
        : '';
    const defaultPartRaw =
      typeof obj.defaultPart === 'string' ? obj.defaultPart.trim().slice(0, 160) : '';
    const defaultPart = defaultPartRaw || replacementPartsRest || `${brandModel} replacement part`;
    const baselineReplacedText =
      typeof obj.baselineReplacedText === 'string'
        ? obj.baselineReplacedText.trim().slice(0, 60)
        : '';
    result.push({
      id,
      system,
      brandModel,
      serialSpecs,
      defaultPart,
      replacementPartsRest,
      ...(baselineReplacedText ? { baselineReplacedText } : {}),
      isCustom: true,
    });
  }
  return result;
}

export function loadCachedCustomEquipment(): EquipmentRosterItem[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_EQUIPMENT_STORAGE_KEY);
    if (!raw) return [];
    return normalizeCustomEquipmentList(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveCachedCustomEquipment(list: EquipmentRosterItem[]): void {
  try {
    window.localStorage.setItem(
      CUSTOM_EQUIPMENT_STORAGE_KEY,
      JSON.stringify(normalizeCustomEquipmentList(list))
    );
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function parseCustomEquipmentFromOverride(
  contentOverrides?: Record<string, string>
): EquipmentRosterItem[] | null {
  const raw = contentOverrides?.[CUSTOM_EQUIPMENT_OVERRIDE_KEY];
  if (!raw || typeof raw !== 'string') return null;
  try {
    return normalizeCustomEquipmentList(JSON.parse(raw));
  } catch {
    return null;
  }
}

const SAFE_RECEIPT_DATA_URL_RE =
  /^data:(image\/(?:png|jpeg|jpg|webp|gif)|application\/pdf);base64,[A-Za-z0-9+/=]+$/i;

export function sanitizeEquipmentReceipt(raw: unknown): EquipmentReceipt | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const safeUrl =
    typeof obj.url === 'string' ? toSafeHttpUrl(obj.url.trim()) ?? undefined : undefined;
  const rawDataUrl = typeof obj.dataUrl === 'string' ? obj.dataUrl.trim() : '';
  const safeDataUrl =
    rawDataUrl && SAFE_RECEIPT_DATA_URL_RE.test(rawDataUrl) ? rawDataUrl : undefined;
  if (!safeUrl && !safeDataUrl) return null;

  const fileName =
    typeof obj.fileName === 'string' && obj.fileName.trim()
      ? obj.fileName.trim().slice(0, 120)
      : undefined;
  const mimeType =
    typeof obj.mimeType === 'string' && obj.mimeType.trim()
      ? obj.mimeType.trim().slice(0, 60)
      : undefined;
  const uploadedAt =
    typeof obj.uploadedAt === 'string' && obj.uploadedAt.trim()
      ? obj.uploadedAt.trim().slice(0, 40)
      : undefined;

  return {
    ...(safeUrl ? { url: safeUrl } : {}),
    ...(safeDataUrl ? { dataUrl: safeDataUrl } : {}),
    ...(fileName ? { fileName } : {}),
    ...(mimeType ? { mimeType } : {}),
    ...(uploadedAt ? { uploadedAt } : {}),
  };
}

export function normalizeEquipmentReceiptMap(raw: unknown): EquipmentReceiptMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: EquipmentReceiptMap = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const cleanKey = key.trim().slice(0, 100);
    if (!cleanKey) continue;
    const cleanReceipt = sanitizeEquipmentReceipt(value);
    if (cleanReceipt) {
      result[cleanKey] = cleanReceipt;
    }
  }
  return result;
}

export function loadCachedEquipmentReceipts(): EquipmentReceiptMap {
  try {
    const raw = window.localStorage.getItem(EQUIPMENT_RECEIPTS_STORAGE_KEY);
    if (!raw) return {};
    return normalizeEquipmentReceiptMap(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function saveCachedEquipmentReceipts(map: EquipmentReceiptMap): boolean {
  try {
    window.localStorage.setItem(
      EQUIPMENT_RECEIPTS_STORAGE_KEY,
      JSON.stringify(normalizeEquipmentReceiptMap(map))
    );
    return true;
  } catch {
    return false;
  }
}

export function parseReceiptsFromOverride(
  contentOverrides?: Record<string, string>
): EquipmentReceiptMap | null {
  const raw = contentOverrides?.[EQUIPMENT_RECEIPTS_OVERRIDE_KEY];
  if (!raw || typeof raw !== 'string') return null;
  try {
    return normalizeEquipmentReceiptMap(JSON.parse(raw));
  } catch {
    return null;
  }
}

/**
 * Serializes URL-based receipts (and lightweight attachments under 32 KB total)
 * for syncing via Apps Script contentOverrides without exceeding ScriptProperties limits.
 */
export function buildSyncableReceiptsPayload(map: EquipmentReceiptMap): EquipmentReceiptMap {
  const syncable: EquipmentReceiptMap = {};
  let approxBytes = 0;
  const MAX_SYNC_BYTES = 30000;

  for (const [key, rec] of Object.entries(map)) {
    if (rec.url) {
      const entry: EquipmentReceipt = {
        url: rec.url,
        ...(rec.fileName ? { fileName: rec.fileName } : {}),
        ...(rec.uploadedAt ? { uploadedAt: rec.uploadedAt } : {}),
      };
      const size = JSON.stringify(entry).length;
      if (approxBytes + size <= MAX_SYNC_BYTES) {
        syncable[key] = entry;
        approxBytes += size;
      }
    } else if (rec.dataUrl && rec.dataUrl.length <= 12000) {
      const size = JSON.stringify(rec).length;
      if (approxBytes + size <= MAX_SYNC_BYTES) {
        syncable[key] = rec;
        approxBytes += size;
      }
    }
  }
  return syncable;
}

/**
 * Reads an uploaded receipt image or PDF file into a safe compact data URL.
 * Images are resized to max 1280px JPEG for crisp readability and fast storage.
 */
export async function readReceiptFileAsDataUrl(file: File): Promise<{
  dataUrl: string;
  fileName: string;
  mimeType: string;
}> {
  const fileName = (file.name || 'Receipt').trim().slice(0, 120);
  const mime = (file.type || '').toLowerCase();

  if (mime === 'application/pdf' || fileName.toLowerCase().endsWith('.pdf')) {
    if (file.size > 1.5 * 1024 * 1024) {
      throw new Error('PDF receipt must be under 1.5 MB. For larger PDFs, paste a share link instead.');
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Could not read the PDF file.'));
      reader.readAsDataURL(file);
    });
    if (!SAFE_RECEIPT_DATA_URL_RE.test(dataUrl)) {
      throw new Error('Invalid PDF file format.');
    }
    return { dataUrl, fileName, mimeType: 'application/pdf' };
  }

  if (!mime.startsWith('image/')) {
    throw new Error('Please upload an image (JPG, PNG, WebP) or PDF receipt, or paste a receipt link.');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the image file.'));
    reader.readAsDataURL(file);
  });

  // Compress image via canvas so receipts stay crisp yet lightweight for localStorage
  const compressed = await new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 1280;
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawDataUrl);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      } catch {
        resolve(rawDataUrl);
      }
    };
    img.onerror = () => resolve(rawDataUrl);
    img.src = rawDataUrl;
  });

  if (!SAFE_RECEIPT_DATA_URL_RE.test(compressed)) {
    throw new Error('Unsupported image format.');
  }

  return { dataUrl: compressed, fileName, mimeType: 'image/jpeg' };
}
