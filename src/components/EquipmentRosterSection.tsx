import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronDown,
  History,
  Pencil,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  User,
  Wrench,
  X,
} from 'lucide-react';
import type { EquipmentHistoryRecord } from '../services/reorderApi';
import { POOL_TIME_ZONE } from '../utils/time';
import { ConfirmModal } from './PortalModals';

export const EQUIPMENT_CONTRACTORS_OVERRIDE_KEY = 'equipment:contractors';
export const EQUIPMENT_CONTRACTORS_STORAGE_KEY = 'cw_equipment_contractors_v1';
export const CUSTOM_EQUIPMENT_OVERRIDE_KEY = 'equipment:custom-roster';
export const CUSTOM_EQUIPMENT_STORAGE_KEY = 'cw_custom_equipment_v1';
export const DEFAULT_EQUIPMENT_USERS: readonly string[] = ['Dave', 'Tim', 'Paul'];

const BUILTIN_USER_SET = new Set(DEFAULT_EQUIPMENT_USERS.map((u) => u.toLowerCase()));

export function normalizeContractorList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const cleaned = item.trim().slice(0, 80);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (BUILTIN_USER_SET.has(key) || key === 'sandbox' || seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
  }
  return result;
}

export function loadCachedEquipmentContractors(): string[] {
  try {
    const raw = window.localStorage.getItem(EQUIPMENT_CONTRACTORS_STORAGE_KEY);
    if (!raw) return [];
    return normalizeContractorList(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveCachedEquipmentContractors(list: string[]): void {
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
): string[] | null {
  const raw = contentOverrides?.[EQUIPMENT_CONTRACTORS_OVERRIDE_KEY];
  if (!raw || typeof raw !== 'string') return null;
  try {
    return normalizeContractorList(JSON.parse(raw));
  } catch {
    return null;
  }
}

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

export function normalizeCustomEquipmentList(raw: unknown): EquipmentRosterItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: EquipmentRosterItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id.trim().slice(0, 80) : '';
    const system = typeof obj.system === 'string' ? obj.system.trim().slice(0, 80) : '';
    const brandModel = typeof obj.brandModel === 'string' ? obj.brandModel.trim().slice(0, 100) : '';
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

export const EQUIPMENT_ROSTER: EquipmentRosterItem[] = [
  {
    id: 'water-monitor',
    system: 'Smart Water Monitor',
    brandModel: 'WaterGuru SENSE S2',
    activeBadge: true,
    serialSpecs: 'Replacement unit installed Dec 2026 \u00b7 Skimmer-mounted \u00b7 Daily test at 10:30 AM (mid-Clean cycle)',
    defaultPart: 'WaterGuru C5+ Cassette + 4\u00d7 C alkaline batteries',
    replacementPartsBold: 'WaterGuru C5+ Cassettes',
    replacementPartsRest: ' (3-Pack) + 4\u00d7 C alkaline batteries',
    baselineReplacedText: 'Dec 2026 (unit)',
  },
  {
    id: 'cartridge-filter',
    system: 'Cartridge Filter',
    brandModel: 'Jandy CL460',
    serialSpecs: 'SN: CHEI01030040250528 \u00b7 460 sq. ft. \u00b7 150 GPM max \u00b7 50 psi max',
    defaultPart: '4\u00d7 Jandy R0554600 filter cartridges',
    replacementPartsBold: '4\u00d7 Jandy R0554600',
    replacementPartsRest: ' filter cartridges',
  },
  {
    id: 'ozone-uv-aop',
    system: 'Ozone + UV AOP',
    brandModel: 'Jandy JAOPX200',
    serialSpecs: 'SN: BTWN09010230260007 \u00b7 215 mg/hr ozone \u00b7 Low-TDS (no salt; 50 ppm borates)',
    defaultPart: '2\u00d7 Jandy Kit R0991800 UV-C lamps + 1-way ozone check valve',
    replacementPartsBold: '2\u00d7 Jandy Kit R0991800',
    replacementPartsRest: ' UV-C lamps + 1-way ozone check valve',
  },
  {
    id: 'gas-heater',
    system: 'Gas Pool/Spa Heater',
    brandModel: 'Jandy JXiQ400NK',
    serialSpecs: 'SN: ATEC02051425251251 \u00b7 400,000 BTU natural gas',
    defaultPart: 'Jandy JXi igniter / thermal regulator',
    replacementPartsRest: 'Jandy JXi igniter / thermal regulator (as needed)',
  },
  {
    id: 'variable-speed-pump',
    system: 'Variable-Speed Pump',
    brandModel: 'Hayward SP3220Z1ECM3',
    serialSpecs: '2.70 THP Century M48AB29A04 ECM \u00b7 24/7 low-speed laminar spillover \u00b7 10:00 AM 1-hr Clean Mode + 30-min evening dosing mix',
    defaultPart: 'Hayward TriStar wet-end shaft seal & housing O-ring kit',
    replacementPartsRest: 'Hayward TriStar wet-end shaft seal & housing O-ring kit',
  },
  {
    id: 'valve-actuators',
    system: 'Valve Actuators',
    brandModel: '2\u00d7 Jandy JVA2444',
    serialSpecs: '24 VAC \u00b7 0.75 A (pool/spa suction & spillover diverters)',
    defaultPart: 'Actuator micro-switches & diverter valve O-rings',
    replacementPartsRest: 'Actuator micro-switches & diverter valve O-rings',
  },
  {
    id: 'automation-wifi',
    system: 'Automation & Wi-Fi',
    brandModel: 'Jandy AquaLink RS',
    serialSpecs: 'Power Center Model 6612F (SN: B25RSAMG0549) + iAquaLink 3.0 (iQ30)',
    defaultPart: '1\u00d7 9V lithium backup battery',
    replacementPartsBold: '1\u00d7 9V lithium backup battery',
    replacementPartsRest: ' (inside Power Center)',
  },
];

function getTodayPacificDateInput(): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: POOL_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback below
  }
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function formatDateOnly(isoDate: string): string {
  const match = isoDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return isoDate;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const safeNoonUtc = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (Number.isNaN(safeNoonUtc.getTime())) return isoDate;
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(safeNoonUtc);
}

function getWarrantyStatus(
  warrantyExpires: string,
  todayIso: string
): 'active' | 'soon' | 'expired' | null {
  const wMatch = warrantyExpires.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const tMatch = todayIso.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!wMatch || !tMatch) return null;
  const wMs = Date.UTC(Number(wMatch[1]), Number(wMatch[2]) - 1, Number(wMatch[3]), 12, 0, 0);
  const tMs = Date.UTC(Number(tMatch[1]), Number(tMatch[2]) - 1, Number(tMatch[3]), 12, 0, 0);
  const diffDays = Math.round((wMs - tMs) / (24 * 60 * 60 * 1000));
  if (diffDays < 0) return 'expired';
  if (diffDays <= 60) return 'soon';
  return 'active';
}

interface EquipmentRosterSectionProps {
  history: EquipmentHistoryRecord[];
  isUnlocked: boolean;
  currentEditorName?: string;
  contractors?: string[];
  onUpdateContractors?: (nextContractors: string[]) => void;
  customEquipment?: EquipmentRosterItem[];
  onUpdateCustomEquipment?: (nextItems: EquipmentRosterItem[]) => void;
  isBusy: boolean;
  statusMessage: { text: string; isError: boolean } | null;
  onRequestUnlock: () => Promise<boolean>;
  onSaveReplacement: (params: {
    id: string;
    equipmentId: string;
    equipmentName: string;
    partReplaced: string;
    replacedDate: string;
    replacedBy: string;
    warrantyExpires: string;
    notes: string;
  }) => Promise<boolean>;
  onDeleteReplacement: (entry: EquipmentHistoryRecord) => Promise<boolean>;
  onNavigateMaintenance?: () => void;
}

export function EquipmentRosterSection({
  history,
  isUnlocked,
  currentEditorName,
  contractors = [],
  onUpdateContractors,
  customEquipment = [],
  onUpdateCustomEquipment,
  isBusy,
  statusMessage,
  onRequestUnlock,
  onSaveReplacement,
  onDeleteReplacement,
  onNavigateMaintenance,
}: EquipmentRosterSectionProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [equipmentIdInput, setEquipmentIdInput] = useState<string>(EQUIPMENT_ROSTER[0].id);
  const [replacedDateInput, setReplacedDateInput] = useState<string>(() =>
    getTodayPacificDateInput()
  );
  const [replacedByInput, setReplacedByInput] = useState<string>(currentEditorName || '');
  const [warrantyExpiresInput, setWarrantyExpiresInput] = useState<string>('');
  const [partInput, setPartInput] = useState<string>(EQUIPMENT_ROSTER[0].defaultPart);
  const [notesInput, setNotesInput] = useState<string>('');
  const [localError, setLocalError] = useState<string | null>(null);

  const [addEquipFormOpen, setAddEquipFormOpen] = useState(false);
  const [editingCustomEquipId, setEditingCustomEquipId] = useState<string | null>(null);
  const [newEquipSystem, setNewEquipSystem] = useState('');
  const [newEquipBrandModel, setNewEquipBrandModel] = useState('');
  const [newEquipSerialSpecs, setNewEquipSerialSpecs] = useState('');
  const [newEquipParts, setNewEquipParts] = useState('');
  const [newEquipBaseline, setNewEquipBaseline] = useState('');
  const [newEquipError, setNewEquipError] = useState<string | null>(null);
  const [pendingDeleteEquipment, setPendingDeleteEquipment] = useState<EquipmentRosterItem | null>(
    null
  );

  const [replacedByOpen, setReplacedByOpen] = useState(false);
  const [isFilteringReplacedBy, setIsFilteringReplacedBy] = useState(false);
  const [newContractorDraft, setNewContractorDraft] = useState('');
  const [editingContractorName, setEditingContractorName] = useState<string | null>(null);
  const [editingContractorDraft, setEditingContractorDraft] = useState('');

  const [filterEquipmentId, setFilterEquipmentId] = useState<string>('all');
  const [pendingDelete, setPendingDelete] = useState<EquipmentHistoryRecord | null>(null);
  const todayPacific = useMemo(() => getTodayPacificDateInput(), []);

  const formCardRef = useRef<HTMLDivElement | null>(null);
  const addEquipFormRef = useRef<HTMLDivElement | null>(null);
  const replacedByWrapRef = useRef<HTMLDivElement | null>(null);
  const replacedByInputRef = useRef<HTMLInputElement | null>(null);

  const normalizedCustomEquipment = useMemo(
    () => normalizeCustomEquipmentList(customEquipment),
    [customEquipment]
  );

  const fullRoster = useMemo(
    () => [...EQUIPMENT_ROSTER, ...normalizedCustomEquipment],
    [normalizedCustomEquipment]
  );

  const commitCustomEquipment = (nextList: EquipmentRosterItem[]) => {
    const normalized = normalizeCustomEquipmentList(nextList);
    if (onUpdateCustomEquipment) {
      onUpdateCustomEquipment(normalized);
    } else {
      saveCachedCustomEquipment(normalized);
    }
  };

  useEffect(() => {
    if (!replacedByOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        replacedByWrapRef.current &&
        !replacedByWrapRef.current.contains(event.target as Node)
      ) {
        setReplacedByOpen(false);
        setIsFilteringReplacedBy(false);
        setEditingContractorName(null);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [replacedByOpen]);

  const userOptions = useMemo(() => {
    const list = [...DEFAULT_EQUIPMENT_USERS];
    const editorClean = (currentEditorName || '').trim();
    if (
      editorClean &&
      editorClean.toLowerCase() !== 'sandbox' &&
      !list.some((u) => u.toLowerCase() === editorClean.toLowerCase())
    ) {
      list.push(editorClean);
    }
    return list;
  }, [currentEditorName]);

  const savedContractors = useMemo(() => normalizeContractorList(contractors), [contractors]);

  const historicalOnlyContractors = useMemo(() => {
    const known = new Set<string>([
      ...userOptions.map((u) => u.toLowerCase()),
      ...savedContractors.map((c) => c.toLowerCase()),
      'sandbox',
    ]);
    const extras: string[] = [];
    for (const rec of history) {
      const candidate = (rec.replacedBy || '').trim();
      if (!candidate) continue;
      const key = candidate.toLowerCase();
      if (known.has(key)) continue;
      known.add(key);
      extras.push(candidate);
    }
    return extras;
  }, [history, savedContractors, userOptions]);

  const allContractors = useMemo(
    () => [
      ...savedContractors.map((name) => ({ name, isSaved: true })),
      ...historicalOnlyContractors.map((name) => ({ name, isSaved: false })),
    ],
    [historicalOnlyContractors, savedContractors]
  );

  const normalizedFilter = isFilteringReplacedBy ? replacedByInput.trim().toLowerCase() : '';

  const filteredUsers = useMemo(() => {
    if (!normalizedFilter) return userOptions;
    return userOptions.filter((name) => name.toLowerCase().includes(normalizedFilter));
  }, [normalizedFilter, userOptions]);

  const filteredContractors = useMemo(() => {
    if (!normalizedFilter) return allContractors;
    return allContractors.filter((item) => item.name.toLowerCase().includes(normalizedFilter));
  }, [allContractors, normalizedFilter]);

  const trimmedTypedValue = replacedByInput.trim();
  const canQuickAddTypedContractor = useMemo(() => {
    if (!trimmedTypedValue) return false;
    const key = trimmedTypedValue.toLowerCase();
    if (key === 'sandbox') return false;
    if (userOptions.some((u) => u.toLowerCase() === key)) return false;
    if (savedContractors.some((c) => c.toLowerCase() === key)) return false;
    return true;
  }, [savedContractors, trimmedTypedValue, userOptions]);

  const commitContractors = (nextList: string[]) => {
    const normalized = normalizeContractorList(nextList);
    if (onUpdateContractors) {
      onUpdateContractors(normalized);
    } else {
      saveCachedEquipmentContractors(normalized);
    }
  };

  const handleSelectReplacedBy = (name: string) => {
    setReplacedByInput(name);
    setReplacedByOpen(false);
    setIsFilteringReplacedBy(false);
    setEditingContractorName(null);
  };

  const handleAddContractor = (rawName: string, selectAfter = true) => {
    const cleaned = rawName.trim().slice(0, 80);
    if (!cleaned) return;
    const key = cleaned.toLowerCase();
    const matchedUser = userOptions.find((u) => u.toLowerCase() === key);
    if (matchedUser) {
      if (selectAfter) handleSelectReplacedBy(matchedUser);
      setNewContractorDraft('');
      return;
    }
    const existingSaved = savedContractors.find((c) => c.toLowerCase() === key);
    if (!existingSaved) {
      commitContractors([...savedContractors, cleaned]);
    }
    if (selectAfter) {
      handleSelectReplacedBy(existingSaved || cleaned);
    }
    setNewContractorDraft('');
  };

  const handleStartEditContractor = (name: string) => {
    setEditingContractorName(name);
    setEditingContractorDraft(name);
  };

  const handleSaveEditContractor = () => {
    if (!editingContractorName) return;
    const cleaned = editingContractorDraft.trim().slice(0, 80);
    if (!cleaned) {
      setEditingContractorName(null);
      return;
    }
    const oldKey = editingContractorName.toLowerCase();
    const nextList = savedContractors.some((c) => c.toLowerCase() === oldKey)
      ? savedContractors.map((c) => (c.toLowerCase() === oldKey ? cleaned : c))
      : [...savedContractors, cleaned];
    commitContractors(nextList);
    if (replacedByInput.trim().toLowerCase() === oldKey) {
      setReplacedByInput(cleaned);
    }
    setEditingContractorName(null);
    setEditingContractorDraft('');
  };

  const handleDeleteContractor = (name: string) => {
    const key = name.toLowerCase();
    commitContractors(savedContractors.filter((c) => c.toLowerCase() !== key));
    if (editingContractorName?.toLowerCase() === key) {
      setEditingContractorName(null);
    }
  };

  // Sort history newest replacedDate first, breaking ties by loggedAtISO descending
  const sortedHistory = useMemo(() => {
    return [...history].sort((a, b) => {
      if (a.replacedDate !== b.replacedDate) {
        return b.replacedDate.localeCompare(a.replacedDate);
      }
      return (b.loggedAtISO || '').localeCompare(a.loggedAtISO || '');
    });
  }, [history]);

  // Latest logged replacement per equipment ID
  const latestByEquipment = useMemo(() => {
    const map = new Map<string, EquipmentHistoryRecord>();
    for (const rec of sortedHistory) {
      if (!map.has(rec.equipmentId)) {
        map.set(rec.equipmentId, rec);
      }
    }
    return map;
  }, [sortedHistory]);

  // Latest entry with a warranty expiration date per equipment ID (preserves unit warranty if a minor part is logged without a warranty)
  const latestWarrantyByEquipment = useMemo(() => {
    const map = new Map<string, EquipmentHistoryRecord>();
    for (const rec of sortedHistory) {
      if (rec.warrantyExpires && !map.has(rec.equipmentId)) {
        map.set(rec.equipmentId, rec);
      }
    }
    return map;
  }, [sortedHistory]);

  const filteredHistory = useMemo(() => {
    if (filterEquipmentId === 'all') return sortedHistory;
    return sortedHistory.filter((rec) => rec.equipmentId === filterEquipmentId);
  }, [filterEquipmentId, sortedHistory]);

  const openAddEquipmentForm = async (existing?: EquipmentRosterItem) => {
    if (!isUnlocked) {
      const ok = await onRequestUnlock();
      if (!ok) return;
    }
    setFormOpen(false);
    setEditingId(null);
    setNewEquipError(null);
    if (existing) {
      setEditingCustomEquipId(existing.id);
      setNewEquipSystem(existing.system);
      setNewEquipBrandModel(existing.brandModel);
      setNewEquipSerialSpecs(existing.serialSpecs || '');
      setNewEquipParts(existing.replacementPartsRest || existing.defaultPart || '');
      setNewEquipBaseline(existing.baselineReplacedText || '');
    } else {
      setEditingCustomEquipId(null);
      setNewEquipSystem('');
      setNewEquipBrandModel('');
      setNewEquipSerialSpecs('');
      setNewEquipParts('');
      setNewEquipBaseline('');
    }
    setAddEquipFormOpen(true);
    window.setTimeout(() => {
      addEquipFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 20);
  };

  const handleSubmitNewEquipment = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cleanedSystem = newEquipSystem.trim().slice(0, 80);
    const cleanedBrand = newEquipBrandModel.trim().slice(0, 100);
    const cleanedSpecs = newEquipSerialSpecs.trim().slice(0, 220);
    const cleanedParts = newEquipParts.trim().slice(0, 180);
    const cleanedBaseline = newEquipBaseline.trim().slice(0, 60);

    if (!cleanedSystem) {
      setNewEquipError('Please enter the equipment system name.');
      return;
    }
    if (!cleanedBrand) {
      setNewEquipError('Please enter the brand and model.');
      return;
    }

    const nextItem: EquipmentRosterItem = {
      id:
        editingCustomEquipId ||
        `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      system: cleanedSystem,
      brandModel: cleanedBrand,
      serialSpecs: cleanedSpecs,
      defaultPart: cleanedParts || `${cleanedBrand} replacement part`,
      replacementPartsRest: cleanedParts,
      ...(cleanedBaseline ? { baselineReplacedText: cleanedBaseline } : {}),
      isCustom: true,
    };

    const nextList = editingCustomEquipId
      ? normalizedCustomEquipment.map((item) =>
          item.id === editingCustomEquipId ? nextItem : item
        )
      : [...normalizedCustomEquipment, nextItem];

    commitCustomEquipment(nextList);
    setAddEquipFormOpen(false);
    setEditingCustomEquipId(null);
    setNewEquipError(null);
  };

  const handleConfirmDeleteEquipment = () => {
    if (!pendingDeleteEquipment) return;
    const target = pendingDeleteEquipment;
    setPendingDeleteEquipment(null);
    commitCustomEquipment(normalizedCustomEquipment.filter((item) => item.id !== target.id));
    if (filterEquipmentId === target.id) {
      setFilterEquipmentId('all');
    }
    if (editingCustomEquipId === target.id) {
      setAddEquipFormOpen(false);
      setEditingCustomEquipId(null);
    }
  };

  const openLogForm = async (item: EquipmentRosterItem) => {
    if (!isUnlocked) {
      const ok = await onRequestUnlock();
      if (!ok) return;
    }
    setAddEquipFormOpen(false);
    setEditingCustomEquipId(null);
    setLocalError(null);
    setEditingId(null);
    setEquipmentIdInput(item.id);
    setReplacedDateInput(getTodayPacificDateInput());
    setReplacedByInput(currentEditorName || '');
    setWarrantyExpiresInput('');
    setPartInput(item.defaultPart);
    setNotesInput('');
    setFormOpen(true);
    window.setTimeout(() => {
      formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 20);
  };

  const openEditEntry = async (entry: EquipmentHistoryRecord) => {
    if (!isUnlocked) {
      const ok = await onRequestUnlock();
      if (!ok) return;
    }
    setAddEquipFormOpen(false);
    setEditingCustomEquipId(null);
    setLocalError(null);
    setEditingId(entry.id);
    setEquipmentIdInput(entry.equipmentId);
    setReplacedDateInput(entry.replacedDate);
    setReplacedByInput(entry.replacedBy || entry.loggedBy || '');
    setWarrantyExpiresInput(entry.warrantyExpires || '');
    setPartInput(entry.partReplaced);
    setNotesInput(entry.notes || '');
    setFormOpen(true);
    window.setTimeout(() => {
      formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 20);
  };

  const handleEquipmentSelectChange = (nextId: string) => {
    setEquipmentIdInput(nextId);
    if (!editingId) {
      const found = fullRoster.find((e) => e.id === nextId);
      if (found) {
        setPartInput(found.defaultPart);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cleanedDate = replacedDateInput.trim();
    const cleanedPart = partInput.trim();
    const cleanedReplacedBy = replacedByInput.trim();
    const cleanedWarranty = warrantyExpiresInput.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanedDate)) {
      setLocalError('Please select a valid replacement date.');
      return;
    }
    if (cleanedWarranty && !/^\d{4}-\d{2}-\d{2}$/.test(cleanedWarranty)) {
      setLocalError('Please select a valid warranty expiration date or leave it blank.');
      return;
    }
    if (!cleanedPart) {
      setLocalError('Please enter the part or unit that was replaced.');
      return;
    }

    const rosterItem = fullRoster.find((item) => item.id === equipmentIdInput);
    const equipmentName = rosterItem
      ? `${rosterItem.system} (${rosterItem.brandModel})`
      : equipmentIdInput;

    setLocalError(null);
    const id = editingId || `eq-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const ok = await onSaveReplacement({
      id,
      equipmentId: equipmentIdInput,
      equipmentName,
      partReplaced: cleanedPart,
      replacedDate: cleanedDate,
      replacedBy: cleanedReplacedBy,
      warrantyExpires: cleanedWarranty,
      notes: notesInput.trim(),
    });
    if (ok) {
      if (cleanedReplacedBy) {
        const key = cleanedReplacedBy.toLowerCase();
        const isUser = userOptions.some((u) => u.toLowerCase() === key);
        const alreadySaved = savedContractors.some((c) => c.toLowerCase() === key);
        if (!isUser && !alreadySaved && key !== 'sandbox') {
          commitContractors([...savedContractors, cleanedReplacedBy]);
        }
      }
      setFormOpen(false);
      setEditingId(null);
      setReplacedByOpen(false);
      setIsFilteringReplacedBy(false);
      setEditingContractorName(null);
      setWarrantyExpiresInput('');
      setNotesInput('');
    }
  };

  const handleRequestDelete = async (entry: EquipmentHistoryRecord) => {
    if (!isUnlocked) {
      const ok = await onRequestUnlock();
      if (!ok) return;
    }
    setPendingDelete(entry);
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    const target = pendingDelete;
    setPendingDelete(null);
    const ok = await onDeleteReplacement(target);
    if (ok && editingId === target.id) {
      setFormOpen(false);
      setEditingId(null);
    }
  };

  return (
    <div className="cw-equipment-stack">
      <div className="cw-sheet-wrap cw-equipment-card">
        <div className="header">
          <div>
            <h1>Installed Equipment &amp; Replacement Parts Roster (v5)</h1>
            <p>
              Backyard Pool &middot; 13,440 gal &middot; Spring 2026 Plaster &middot; Replacement
              WaterGuru SENSE S2 Active
            </p>
          </div>
          <div className="cw-header-actions">
            {isUnlocked && (
              <button
                type="button"
                className="cw-sheet-open-btn cw-equip-add-btn"
                disabled={isBusy}
                onClick={() => {
                  void openAddEquipmentForm();
                }}
              >
                <Plus size={14} aria-hidden="true" />
                Add Equipment
              </button>
            )}
            {onNavigateMaintenance && (
              <button
                type="button"
                className="cw-sheet-open-btn"
                onClick={onNavigateMaintenance}
              >
                Maintenance &rarr;
              </button>
            )}
          </div>
        </div>

        <div className="panel">
          {statusMessage && (
            <div
              role="status"
              className={`cw-status-banner cw-equip-status-banner${statusMessage.isError ? ' error' : ''}`}
            >
              {statusMessage.text}
            </div>
          )}

          {addEquipFormOpen && isUnlocked && (
            <div ref={addEquipFormRef} className="cw-equip-form-card">
              <div className="cw-equip-form-header">
                <h2>{editingCustomEquipId ? 'Edit Equipment' : 'Add New Equipment'}</h2>
                <p>
                  Adds an item to the Installed Equipment Roster so you can track its replacement
                  dates, contractors, and warranties.
                </p>
              </div>
              <form onSubmit={handleSubmitNewEquipment}>
                <div className="cw-edit-grid cw-equip-form-grid">
                  <div className="cw-edit-field">
                    <label htmlFor="cw-new-eq-system">System</label>
                    <input
                      id="cw-new-eq-system"
                      type="text"
                      className="cw-edit-input"
                      value={newEquipSystem}
                      onChange={(e) => setNewEquipSystem(e.target.value)}
                      placeholder="e.g. Robotic Pool Cleaner, Pool Light"
                      maxLength={80}
                      required
                    />
                  </div>

                  <div className="cw-edit-field">
                    <label htmlFor="cw-new-eq-brand">Brand &amp; Model</label>
                    <input
                      id="cw-new-eq-brand"
                      type="text"
                      className="cw-edit-input"
                      value={newEquipBrandModel}
                      onChange={(e) => setNewEquipBrandModel(e.target.value)}
                      placeholder="e.g. Polaris VRX iQ+"
                      maxLength={100}
                      required
                    />
                  </div>

                  <div className="cw-edit-field">
                    <label htmlFor="cw-new-eq-specs">Serial / Specs (optional)</label>
                    <input
                      id="cw-new-eq-specs"
                      type="text"
                      className="cw-edit-input"
                      value={newEquipSerialSpecs}
                      onChange={(e) => setNewEquipSerialSpecs(e.target.value)}
                      placeholder="e.g. SN: ... · Key specs or schedule"
                      maxLength={220}
                    />
                  </div>

                  <div className="cw-edit-field">
                    <label htmlFor="cw-new-eq-parts">Exact Replacement Parts (optional)</label>
                    <input
                      id="cw-new-eq-parts"
                      type="text"
                      className="cw-edit-input"
                      value={newEquipParts}
                      onChange={(e) => setNewEquipParts(e.target.value)}
                      placeholder="e.g. Filter canister, tracks, brushes"
                      maxLength={180}
                    />
                  </div>

                  <div className="cw-edit-field">
                    <label htmlFor="cw-new-eq-baseline">Installed / Baseline Date (optional)</label>
                    <input
                      id="cw-new-eq-baseline"
                      type="text"
                      className="cw-edit-input"
                      value={newEquipBaseline}
                      onChange={(e) => setNewEquipBaseline(e.target.value)}
                      placeholder="e.g. Jan 2027 (unit)"
                      maxLength={60}
                    />
                  </div>
                </div>

                {newEquipError && (
                  <div className="cw-dose-inline-error" role="alert">
                    {newEquipError}
                  </div>
                )}

                <div className="cw-edit-form-actions">
                  <button
                    type="button"
                    className="cw-refresh-btn"
                    onClick={() => {
                      setAddEquipFormOpen(false);
                      setEditingCustomEquipId(null);
                      setNewEquipError(null);
                    }}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="cw-btn-primary">
                    {editingCustomEquipId ? 'Update Equipment' : 'Save Equipment'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {formOpen && isUnlocked && (
            <div ref={formCardRef} className="cw-equip-form-card">
              <div className="cw-equip-form-header">
                <h2>{editingId ? 'Edit Replacement Record' : 'Log Equipment / Part Replacement'}</h2>
                <p>
                  Saves to the Equipment History Log and updates the Last Replaced date on the
                  roster.
                </p>
              </div>
              <form onSubmit={handleSubmit}>
                <div className="cw-edit-grid cw-equip-form-grid">
                  <div className="cw-edit-field">
                    <label htmlFor="cw-eq-select">Equipment</label>
                    <select
                      id="cw-eq-select"
                      className="cw-edit-input"
                      value={equipmentIdInput}
                      onChange={(e) => handleEquipmentSelectChange(e.target.value)}
                      disabled={isBusy}
                    >
                      {fullRoster.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.system} — {item.brandModel}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="cw-edit-field">
                    <label htmlFor="cw-eq-date">Date Replaced</label>
                    <input
                      id="cw-eq-date"
                      type="date"
                      className="cw-edit-input"
                      value={replacedDateInput}
                      onChange={(e) => setReplacedDateInput(e.target.value)}
                      disabled={isBusy}
                      required
                    />
                  </div>

                  <div className="cw-edit-field" ref={replacedByWrapRef}>
                    <label htmlFor="cw-eq-replaced-by">Replaced By</label>
                    <div className="cw-combobox">
                      <input
                        ref={replacedByInputRef}
                        id="cw-eq-replaced-by"
                        type="text"
                        role="combobox"
                        aria-expanded={replacedByOpen}
                        aria-controls="cw-eq-replaced-by-listbox"
                        aria-autocomplete="list"
                        autoComplete="off"
                        className="cw-edit-input cw-combobox-input"
                        value={replacedByInput}
                        onFocus={() => {
                          setReplacedByOpen(true);
                          setIsFilteringReplacedBy(false);
                        }}
                        onChange={(e) => {
                          setReplacedByInput(e.target.value);
                          setReplacedByOpen(true);
                          setIsFilteringReplacedBy(true);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            setReplacedByOpen(false);
                            setIsFilteringReplacedBy(false);
                          } else if (e.key === 'ArrowDown' && !replacedByOpen) {
                            e.preventDefault();
                            setReplacedByOpen(true);
                            setIsFilteringReplacedBy(false);
                          }
                        }}
                        placeholder="Select or type user / contractor..."
                        maxLength={80}
                        disabled={isBusy}
                      />
                      <button
                        type="button"
                        className={`cw-combobox-toggle${replacedByOpen ? ' open' : ''}`}
                        aria-label={
                          replacedByOpen
                            ? 'Close users and contractors list'
                            : 'Open users and contractors list'
                        }
                        aria-expanded={replacedByOpen}
                        disabled={isBusy}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          const nextOpen = !replacedByOpen;
                          setReplacedByOpen(nextOpen);
                          setIsFilteringReplacedBy(false);
                          if (nextOpen) {
                            replacedByInputRef.current?.focus();
                          }
                        }}
                      >
                        <ChevronDown size={15} aria-hidden="true" />
                      </button>

                      {replacedByOpen && (
                        <div
                          id="cw-eq-replaced-by-listbox"
                          role="listbox"
                          aria-label="Users and Contractors"
                          className="cw-combobox-menu"
                        >
                          {filteredUsers.length > 0 && (
                            <div className="cw-combobox-group">
                              <div className="cw-combobox-group-label">
                                <User size={11} aria-hidden="true" />
                                Users
                              </div>
                              {filteredUsers.map((userName) => {
                                const isSelected =
                                  replacedByInput.trim().toLowerCase() === userName.toLowerCase();
                                return (
                                  <button
                                    key={userName}
                                    type="button"
                                    role="option"
                                    aria-selected={isSelected}
                                    className={`cw-combobox-option${isSelected ? ' selected' : ''}`}
                                    onClick={() => handleSelectReplacedBy(userName)}
                                  >
                                    <span className="cw-combobox-option-text">{userName}</span>
                                    {isSelected && <Check size={13} aria-hidden="true" />}
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          <div className="cw-combobox-group">
                            <div className="cw-combobox-group-label">
                              <Wrench size={11} aria-hidden="true" />
                              Contractors
                            </div>
                            {filteredContractors.length === 0 ? (
                              <div className="cw-combobox-empty">
                                {normalizedFilter
                                  ? 'No matching contractors'
                                  : 'No saved contractors yet'}
                              </div>
                            ) : (
                              filteredContractors.map(({ name, isSaved }) => {
                                const isSelected =
                                  replacedByInput.trim().toLowerCase() === name.toLowerCase();
                                const isEditingThis =
                                  editingContractorName?.toLowerCase() === name.toLowerCase();

                                if (isEditingThis) {
                                  return (
                                    <div key={name} className="cw-combobox-inline-edit">
                                      <input
                                        type="text"
                                        className="cw-combobox-inline-input"
                                        value={editingContractorDraft}
                                        onChange={(e) => setEditingContractorDraft(e.target.value)}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter') {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            handleSaveEditContractor();
                                          } else if (e.key === 'Escape') {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            setEditingContractorName(null);
                                          }
                                        }}
                                        maxLength={80}
                                        autoFocus
                                        aria-label={`Edit contractor ${name}`}
                                      />
                                      <button
                                        type="button"
                                        className="cw-combobox-icon-btn confirm"
                                        title="Save contractor name"
                                        aria-label="Save contractor name"
                                        onClick={handleSaveEditContractor}
                                      >
                                        <Check size={13} aria-hidden="true" />
                                      </button>
                                      <button
                                        type="button"
                                        className="cw-combobox-icon-btn"
                                        title="Cancel edit"
                                        aria-label="Cancel edit"
                                        onClick={() => setEditingContractorName(null)}
                                      >
                                        <X size={13} aria-hidden="true" />
                                      </button>
                                    </div>
                                  );
                                }

                                return (
                                  <div
                                    key={name}
                                    className={`cw-combobox-option-row${isSelected ? ' selected' : ''}`}
                                  >
                                    <button
                                      type="button"
                                      role="option"
                                      aria-selected={isSelected}
                                      className="cw-combobox-option-main"
                                      onClick={() => handleSelectReplacedBy(name)}
                                    >
                                      <span className="cw-combobox-option-text">{name}</span>
                                      {isSelected && <Check size={13} aria-hidden="true" />}
                                    </button>
                                    <div className="cw-combobox-option-actions">
                                      <button
                                        type="button"
                                        className="cw-combobox-icon-btn"
                                        title={`Edit ${name}`}
                                        aria-label={`Edit contractor ${name}`}
                                        onClick={() => handleStartEditContractor(name)}
                                      >
                                        <Pencil size={12} aria-hidden="true" />
                                      </button>
                                      {isSaved && (
                                        <button
                                          type="button"
                                          className="cw-combobox-icon-btn danger"
                                          title={`Remove ${name}`}
                                          aria-label={`Remove contractor ${name}`}
                                          onClick={() => handleDeleteContractor(name)}
                                        >
                                          <Trash2 size={12} aria-hidden="true" />
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                );
                              })
                            )}
                          </div>

                          {canQuickAddTypedContractor && (
                            <button
                              type="button"
                              className="cw-combobox-quick-add"
                              onClick={() => handleAddContractor(trimmedTypedValue, true)}
                            >
                              <Plus size={13} aria-hidden="true" />
                              Save &ldquo;{trimmedTypedValue}&rdquo; as Contractor
                            </button>
                          )}

                          <div className="cw-combobox-add-row">
                            <input
                              type="text"
                              className="cw-combobox-inline-input"
                              value={newContractorDraft}
                              onChange={(e) => setNewContractorDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  handleAddContractor(newContractorDraft, true);
                                }
                              }}
                              placeholder="Add new contractor..."
                              maxLength={80}
                              aria-label="Add new contractor"
                            />
                            <button
                              type="button"
                              className="cw-combobox-add-btn"
                              disabled={!newContractorDraft.trim()}
                              onClick={() => handleAddContractor(newContractorDraft, true)}
                            >
                              <Plus size={12} aria-hidden="true" />
                              Add
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="cw-edit-field">
                    <label htmlFor="cw-eq-warranty">Warranty Expires (optional)</label>
                    <input
                      id="cw-eq-warranty"
                      type="date"
                      className="cw-edit-input"
                      value={warrantyExpiresInput}
                      onChange={(e) => setWarrantyExpiresInput(e.target.value)}
                      disabled={isBusy}
                    />
                  </div>

                  <div className="cw-edit-field">
                    <label htmlFor="cw-eq-part">Part / Unit Replaced</label>
                    <input
                      id="cw-eq-part"
                      type="text"
                      className="cw-edit-input"
                      value={partInput}
                      onChange={(e) => setPartInput(e.target.value)}
                      placeholder="e.g. 4× Jandy R0554600 filter cartridges"
                      maxLength={160}
                      disabled={isBusy}
                      required
                    />
                  </div>

                  <div className="cw-edit-field">
                    <label htmlFor="cw-eq-notes">Notes / Serial / Cost (optional)</label>
                    <input
                      id="cw-eq-notes"
                      type="text"
                      className="cw-edit-input"
                      value={notesInput}
                      onChange={(e) => setNotesInput(e.target.value)}
                      placeholder="e.g. Warranty unit, new SN, vendor or cost"
                      maxLength={200}
                      disabled={isBusy}
                    />
                  </div>
                </div>

                {localError && (
                  <div className="cw-dose-inline-error" role="alert">
                    {localError}
                  </div>
                )}

                <div className="cw-edit-form-actions">
                  <button
                    type="button"
                    className="cw-refresh-btn"
                    disabled={isBusy}
                    onClick={() => {
                      setFormOpen(false);
                      setEditingId(null);
                      setLocalError(null);
                    }}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="cw-btn-primary" disabled={isBusy}>
                    {isBusy
                      ? 'Saving...'
                      : editingId
                        ? 'Update Entry'
                        : 'Save Replacement'}
                  </button>
                </div>
              </form>
            </div>
          )}

          <div className="table-wrap">
            <table className="cw-roster-table">
              <thead>
                <tr>
                  <th>System</th>
                  <th>Brand &amp; Model</th>
                  <th>Serial / Specs</th>
                  <th>Exact Replacement Parts</th>
                  <th>Last Replaced</th>
                  <th>Replaced By</th>
                  <th>Warranty Expires</th>
                </tr>
              </thead>
              <tbody>
                {fullRoster.map((item) => {
                  const latest = latestByEquipment.get(item.id);
                  const warrantyRec = latest?.warrantyExpires
                    ? latest
                    : latestWarrantyByEquipment.get(item.id);
                  const warrantyStatus = warrantyRec?.warrantyExpires
                    ? getWarrantyStatus(warrantyRec.warrantyExpires, todayPacific)
                    : null;
                  const replacedByText = latest ? latest.replacedBy || latest.loggedBy || '' : '';

                  return (
                    <tr key={item.id}>
                      <td>
                        <div className="cw-equip-system-cell">
                          <strong>{item.system}</strong>
                          {item.isCustom && isUnlocked && (
                            <div className="cw-equip-custom-actions">
                              <button
                                type="button"
                                className="cw-dose-link-btn"
                                onClick={() => {
                                  void openAddEquipmentForm(item);
                                }}
                              >
                                <Pencil size={11} aria-hidden="true" />
                                Edit
                              </button>
                              <button
                                type="button"
                                className="cw-dose-link-btn danger"
                                onClick={() => setPendingDeleteEquipment(item)}
                              >
                                <Trash2 size={11} aria-hidden="true" />
                                Delete
                              </button>
                            </div>
                          )}
                        </div>
                      </td>
                      <td>
                        {item.activeBadge ? (
                          <div className="cw-roster-model">
                            <strong>{item.brandModel}</strong>
                            <span className="cw-active-badge">ACTIVE</span>
                          </div>
                        ) : (
                          <strong>{item.brandModel}</strong>
                        )}
                      </td>
                      <td>{item.serialSpecs || '\u2014'}</td>
                      <td>
                        {item.replacementPartsBold || item.replacementPartsRest ? (
                          <>
                            {item.replacementPartsBold && (
                              <strong>{item.replacementPartsBold}</strong>
                            )}
                            {item.replacementPartsRest}
                          </>
                        ) : (
                          <span className="cw-equip-no-date">&mdash;</span>
                        )}
                      </td>
                      <td>
                        <div className="cw-equip-replaced-cell">
                          {latest ? (
                            <div className="cw-equip-replaced-meta">
                              <span className="cw-equip-date-pill">
                                <Calendar size={12} aria-hidden="true" />
                                {formatDateOnly(latest.replacedDate)}
                              </span>
                              <span className="cw-equip-replaced-sub">{latest.partReplaced}</span>
                            </div>
                          ) : item.baselineReplacedText ? (
                            <span className="cw-equip-baseline-date">
                              {item.baselineReplacedText}
                            </span>
                          ) : (
                            <span className="cw-equip-no-date">Not logged</span>
                          )}
                          {isUnlocked && (
                            <button
                              type="button"
                              className="cw-mark-complete-btn cw-equip-update-btn"
                              disabled={isBusy}
                              onClick={() => {
                                void openLogForm(item);
                              }}
                            >
                              Update Date
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="nowrap">
                        {replacedByText ? (
                          <span className="cw-equip-replaced-by">{replacedByText}</span>
                        ) : (
                          <span className="cw-equip-no-date">&mdash;</span>
                        )}
                      </td>
                      <td>
                        {warrantyRec?.warrantyExpires ? (
                          <div className="cw-equip-replaced-meta">
                            <span
                              className={`cw-equip-warranty-pill ${warrantyStatus || 'active'}`}
                            >
                              {warrantyStatus === 'expired' || warrantyStatus === 'soon' ? (
                                <ShieldAlert size={12} aria-hidden="true" />
                              ) : (
                                <ShieldCheck size={12} aria-hidden="true" />
                              )}
                              {formatDateOnly(warrantyRec.warrantyExpires)}
                            </span>
                            {warrantyStatus === 'expired' && (
                              <span className="cw-equip-warranty-note expired">Expired</span>
                            )}
                            {warrantyStatus === 'soon' && (
                              <span className="cw-equip-warranty-note soon">Expiring soon</span>
                            )}
                            {latest && warrantyRec.id !== latest.id && (
                              <span className="cw-equip-replaced-sub">
                                {warrantyRec.partReplaced}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="cw-equip-no-date">&mdash;</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="cw-sheet-wrap cw-equipment-card">
        <div className="header">
          <div className="cw-rules-header-title">
            <History size={20} aria-hidden="true" />
            <div>
              <h2>Equipment Replacement History Log</h2>
              <p>
                {filteredHistory.length}{' '}
                {filteredHistory.length === 1 ? 'logged replacement' : 'logged replacements'}
                {filterEquipmentId !== 'all' ? ' (filtered)' : ''} &middot; Newest first
              </p>
            </div>
          </div>
          <div className="cw-header-actions">
            <label className="cw-maint-year-picker">
              <span className="cw-maint-year-label">Filter</span>
              <select
                aria-label="Filter replacement history by equipment"
                value={filterEquipmentId}
                onChange={(e) => setFilterEquipmentId(e.target.value)}
              >
                <option value="all">All Equipment</option>
                {fullRoster.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.system}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <div className="panel">
          {filteredHistory.length === 0 ? (
            <div className="cw-equip-empty-history">
              <p>
                {sortedHistory.length === 0
                  ? isUnlocked
                    ? 'No equipment or part replacements logged yet. Click Update Date on any equipment row above to start tracking replacement history.'
                    : 'No equipment or part replacements have been logged yet.'
                  : 'No logged replacements match the selected equipment filter.'}
              </p>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="cw-roster-table cw-history-table">
                <thead>
                  <tr>
                    <th>Date Replaced</th>
                    <th>Equipment</th>
                    <th>Part / Unit Replaced</th>
                    <th>Replaced By</th>
                    <th>Warranty Expires</th>
                    <th>Notes</th>
                    {isUnlocked && <th className="cw-history-actions-col">Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredHistory.map((entry) => {
                    const matched = fullRoster.find((e) => e.id === entry.equipmentId);
                    const displayEquip = matched
                      ? `${matched.system} (${matched.brandModel})`
                      : entry.equipmentName || entry.equipmentId;
                    const entryWarrantyStatus = entry.warrantyExpires
                      ? getWarrantyStatus(entry.warrantyExpires, todayPacific)
                      : null;

                    return (
                      <tr key={entry.id}>
                        <td className="nowrap">
                          <strong>{formatDateOnly(entry.replacedDate)}</strong>
                        </td>
                        <td>{displayEquip}</td>
                        <td>{entry.partReplaced}</td>
                        <td className="nowrap">{entry.replacedBy || entry.loggedBy || '\u2014'}</td>
                        <td className="nowrap">
                          {entry.warrantyExpires ? (
                            <span
                              className={`cw-equip-warranty-pill ${entryWarrantyStatus || 'active'}`}
                            >
                              {formatDateOnly(entry.warrantyExpires)}
                            </span>
                          ) : (
                            '\u2014'
                          )}
                        </td>
                        <td>{entry.notes || '\u2014'}</td>
                        {isUnlocked && (
                          <td className="nowrap cw-history-actions-col">
                            <div className="cw-dose-completed-actions">
                              <button
                                type="button"
                                className="cw-dose-link-btn"
                                disabled={isBusy}
                                onClick={() => {
                                  void openEditEntry(entry);
                                }}
                              >
                                <Pencil size={12} aria-hidden="true" />
                                Edit
                              </button>
                              <button
                                type="button"
                                className="cw-dose-link-btn danger"
                                disabled={isBusy}
                                onClick={() => {
                                  void handleRequestDelete(entry);
                                }}
                              >
                                <Trash2 size={12} aria-hidden="true" />
                                Delete
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <ConfirmModal
        open={Boolean(pendingDelete)}
        message={
          pendingDelete
            ? `Delete the ${formatDateOnly(pendingDelete.replacedDate)} replacement record for "${pendingDelete.partReplaced}"?`
            : ''
        }
        confirmLabel="Delete Record"
        onConfirm={() => {
          void handleConfirmDelete();
        }}
        onCancel={() => setPendingDelete(null)}
      />

      <ConfirmModal
        open={Boolean(pendingDeleteEquipment)}
        message={
          pendingDeleteEquipment
            ? `Remove "${pendingDeleteEquipment.system} (${pendingDeleteEquipment.brandModel})" from the Equipment Roster? Any logged history records will remain in the history log.`
            : ''
        }
        confirmLabel="Remove Equipment"
        onConfirm={handleConfirmDeleteEquipment}
        onCancel={() => setPendingDeleteEquipment(null)}
      />
    </div>
  );
}
