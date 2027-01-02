import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronDown,
  Download,
  ExternalLink,
  FileText,
  History,
  Paperclip,
  Pencil,
  Phone,
  Plus,
  Receipt,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  User,
  Wrench,
  X,
} from 'lucide-react';
import type { EquipmentHistoryRecord } from '../services/reorderApi';
import {
  DEFAULT_EQUIPMENT_USERS,
  formatPhoneDisplay,
  normalizeContractorList,
  normalizeCustomEquipmentList,
  readReceiptFileAsDataUrl,
  sanitizeEquipmentReceipt,
  saveCachedCustomEquipment,
  saveCachedEquipmentContractors,
  saveCachedEquipmentReceipts,
  toTelHref,
  type EquipmentContractor,
  type EquipmentReceipt,
  type EquipmentReceiptMap,
  type EquipmentRosterItem,
} from '../utils/equipmentStorage';
import { toSafeHttpUrl } from '../utils/sanitize';
import { POOL_TIME_ZONE } from '../utils/time';
import { ConfirmModal } from './PortalModals';

export {
  CUSTOM_EQUIPMENT_OVERRIDE_KEY,
  CUSTOM_EQUIPMENT_STORAGE_KEY,
  DEFAULT_EQUIPMENT_USERS,
  EQUIPMENT_CONTRACTORS_OVERRIDE_KEY,
  EQUIPMENT_CONTRACTORS_STORAGE_KEY,
  EQUIPMENT_RECEIPTS_OVERRIDE_KEY,
  EQUIPMENT_RECEIPTS_STORAGE_KEY,
  buildSyncableReceiptsPayload,
  loadCachedCustomEquipment,
  loadCachedEquipmentContractors,
  loadCachedEquipmentReceipts,
  normalizeContractorList,
  normalizeCustomEquipmentList,
  normalizeEquipmentReceiptMap,
  parseContractorsFromOverride,
  parseCustomEquipmentFromOverride,
  parseReceiptsFromOverride,
  saveCachedCustomEquipment,
  saveCachedEquipmentContractors,
  saveCachedEquipmentReceipts,
  type EquipmentContractor,
  type EquipmentReceipt,
  type EquipmentReceiptMap,
  type EquipmentRosterItem,
} from '../utils/equipmentStorage';

export const EQUIPMENT_ROSTER: EquipmentRosterItem[] = [
  {
    id: 'water-monitor',
    system: 'Smart Water Monitor',
    brandModel: 'WaterGuru SENSE S2',
    activeBadge: true,
    serialSpecs:
      'Replacement unit installed Dec 2026 \u00b7 Skimmer-mounted \u00b7 Daily test at 10:30 AM (mid-Clean cycle)',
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
    serialSpecs:
      'SN: BTWN09010230260007 \u00b7 215 mg/hr ozone \u00b7 Low-TDS (no salt; 50 ppm borates)',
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
    serialSpecs:
      '2.70 THP Century M48AB29A04 ECM \u00b7 24/7 low-speed laminar spillover \u00b7 10:00 AM 1-hr Clean Mode + 30-min evening dosing mix',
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

function getUnitReceiptKey(equipmentId: string): string {
  return `unit:${equipmentId}`;
}

function getEntryReceiptKey(entryId: string): string {
  return `entry:${entryId}`;
}

interface ReceiptDraft {
  url: string;
  dataUrl: string;
  fileName: string;
  mimeType: string;
}

const EMPTY_RECEIPT_DRAFT: ReceiptDraft = {
  url: '',
  dataUrl: '',
  fileName: '',
  mimeType: '',
};

interface EquipmentRosterSectionProps {
  history: EquipmentHistoryRecord[];
  isUnlocked: boolean;
  currentEditorName?: string;
  contractors?: EquipmentContractor[];
  onUpdateContractors?: (nextContractors: EquipmentContractor[]) => void;
  customEquipment?: EquipmentRosterItem[];
  onUpdateCustomEquipment?: (nextItems: EquipmentRosterItem[]) => void;
  receipts?: EquipmentReceiptMap;
  onUpdateReceipts?: (nextReceipts: EquipmentReceiptMap) => void;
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
    receiptUrl?: string;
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
  receipts = {},
  onUpdateReceipts,
  isBusy,
  statusMessage,
  onRequestUnlock,
  onSaveReplacement,
  onDeleteReplacement,
  onNavigateMaintenance,
}: EquipmentRosterSectionProps) {
  // Replacement Log form state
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
  const [replReceiptDraft, setReplReceiptDraft] = useState<ReceiptDraft>(EMPTY_RECEIPT_DRAFT);
  const [localError, setLocalError] = useState<string | null>(null);

  // Add / Edit Custom Equipment form state
  const [addEquipFormOpen, setAddEquipFormOpen] = useState(false);
  const [editingCustomEquipId, setEditingCustomEquipId] = useState<string | null>(null);
  const [newEquipSystem, setNewEquipSystem] = useState('');
  const [newEquipBrandModel, setNewEquipBrandModel] = useState('');
  const [newEquipSerialSpecs, setNewEquipSerialSpecs] = useState('');
  const [newEquipParts, setNewEquipParts] = useState('');
  const [newEquipBaseline, setNewEquipBaseline] = useState('');
  const [newEquipReceiptDraft, setNewEquipReceiptDraft] =
    useState<ReceiptDraft>(EMPTY_RECEIPT_DRAFT);
  const [newEquipError, setNewEquipError] = useState<string | null>(null);
  const [pendingDeleteEquipment, setPendingDeleteEquipment] = useState<EquipmentRosterItem | null>(
    null
  );

  // Replaced By editable combobox state
  const [replacedByOpen, setReplacedByOpen] = useState(false);
  const [isFilteringReplacedBy, setIsFilteringReplacedBy] = useState(false);
  const [newContractorNameDraft, setNewContractorNameDraft] = useState('');
  const [newContractorContactDraft, setNewContractorContactDraft] = useState('');
  const [newContractorPhoneDraft, setNewContractorPhoneDraft] = useState('');
  const [editingContractorName, setEditingContractorName] = useState<string | null>(null);
  const [editingContractorNameDraft, setEditingContractorNameDraft] = useState('');
  const [editingContractorContactDraft, setEditingContractorContactDraft] = useState('');
  const [editingContractorPhoneDraft, setEditingContractorPhoneDraft] = useState('');

  // Contractors Directory card form state
  const [contractorCardFormOpen, setContractorCardFormOpen] = useState(false);
  const [contractorCardEditOriginal, setContractorCardEditOriginal] = useState<string | null>(null);
  const [contractorCardName, setContractorCardName] = useState('');
  const [contractorCardContact, setContractorCardContact] = useState('');
  const [contractorCardPhone, setContractorCardPhone] = useState('');
  const [contractorCardError, setContractorCardError] = useState<string | null>(null);
  const [pendingDeleteContractor, setPendingDeleteContractor] =
    useState<EquipmentContractor | null>(null);

  // Quick Receipt Attach / View Modal state
  const [viewingReceipt, setViewingReceipt] = useState<{
    title: string;
    subtitle?: string;
    receiptKey: string;
    receipt: EquipmentReceipt;
  } | null>(null);
  const [attachingReceiptTarget, setAttachingReceiptTarget] = useState<{
    receiptKey: string;
    title: string;
    subtitle?: string;
  } | null>(null);
  const [attachReceiptDraft, setAttachReceiptDraft] = useState<ReceiptDraft>(EMPTY_RECEIPT_DRAFT);
  const [attachReceiptError, setAttachReceiptError] = useState<string | null>(null);

  // History filter & deletion state
  const [filterEquipmentId, setFilterEquipmentId] = useState<string>('all');
  const [pendingDelete, setPendingDelete] = useState<EquipmentHistoryRecord | null>(null);
  const todayPacific = useMemo(() => getTodayPacificDateInput(), []);

  const formCardRef = useRef<HTMLDivElement | null>(null);
  const addEquipFormRef = useRef<HTMLDivElement | null>(null);
  const contractorCardFormRef = useRef<HTMLDivElement | null>(null);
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

  const commitReceipts = (nextMap: EquipmentReceiptMap) => {
    if (onUpdateReceipts) {
      onUpdateReceipts(nextMap);
    } else {
      saveCachedEquipmentReceipts(nextMap);
    }
  };

  const upsertReceiptForKey = (key: string, draft: ReceiptDraft): string | undefined => {
    const trimmedUrl = draft.url.trim();
    const safeUrl = trimmedUrl ? toSafeHttpUrl(trimmedUrl) ?? undefined : undefined;
    const nextReceipt = sanitizeEquipmentReceipt({
      ...(safeUrl ? { url: safeUrl } : {}),
      ...(draft.dataUrl ? { dataUrl: draft.dataUrl } : {}),
      ...(draft.fileName ? { fileName: draft.fileName } : {}),
      ...(draft.mimeType ? { mimeType: draft.mimeType } : {}),
      uploadedAt: todayPacific,
    });

    const nextMap = { ...receipts };
    if (nextReceipt) {
      nextMap[key] = nextReceipt;
    } else {
      delete nextMap[key];
    }
    commitReceipts(nextMap);
    return safeUrl;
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

  useEffect(() => {
    if (!viewingReceipt && !attachingReceiptTarget) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setViewingReceipt(null);
        setAttachingReceiptTarget(null);
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [attachingReceiptTarget, viewingReceipt]);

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

  const contractorByLowerName = useMemo(() => {
    const map = new Map<string, EquipmentContractor>();
    for (const c of savedContractors) {
      map.set(c.name.toLowerCase(), c);
    }
    return map;
  }, [savedContractors]);

  const historicalOnlyContractors = useMemo(() => {
    const known = new Set<string>([
      ...userOptions.map((u) => u.toLowerCase()),
      ...savedContractors.map((c) => c.name.toLowerCase()),
      'sandbox',
    ]);
    const extras: EquipmentContractor[] = [];
    for (const rec of history) {
      const candidate = (rec.replacedBy || '').trim();
      if (!candidate) continue;
      const key = candidate.toLowerCase();
      if (known.has(key)) continue;
      known.add(key);
      extras.push({ name: candidate });
    }
    return extras;
  }, [history, savedContractors, userOptions]);

  const allContractors = useMemo(
    () => [
      ...savedContractors.map((contractor) => ({ contractor, isSaved: true })),
      ...historicalOnlyContractors.map((contractor) => ({ contractor, isSaved: false })),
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
    return allContractors.filter(
      ({ contractor }) =>
        contractor.name.toLowerCase().includes(normalizedFilter) ||
        (contractor.contactName || '').toLowerCase().includes(normalizedFilter) ||
        (contractor.phone || '').toLowerCase().includes(normalizedFilter)
    );
  }, [allContractors, normalizedFilter]);

  const trimmedTypedValue = replacedByInput.trim();
  const canQuickAddTypedContractor = useMemo(() => {
    if (!trimmedTypedValue) return false;
    const key = trimmedTypedValue.toLowerCase();
    if (key === 'sandbox') return false;
    if (userOptions.some((u) => u.toLowerCase() === key)) return false;
    if (savedContractors.some((c) => c.name.toLowerCase() === key)) return false;
    return true;
  }, [savedContractors, trimmedTypedValue, userOptions]);

  const commitContractors = (nextList: EquipmentContractor[]) => {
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

  const handleAddContractor = (
    rawName: string,
    rawContact = '',
    rawPhone = '',
    selectAfter = true
  ) => {
    const cleaned = rawName.trim().slice(0, 80);
    if (!cleaned) return;
    const key = cleaned.toLowerCase();
    const matchedUser = userOptions.find((u) => u.toLowerCase() === key);
    if (matchedUser) {
      if (selectAfter) handleSelectReplacedBy(matchedUser);
      setNewContractorNameDraft('');
      setNewContractorContactDraft('');
      setNewContractorPhoneDraft('');
      return;
    }

    const contactName = rawContact.trim().slice(0, 80);
    const phone = formatPhoneDisplay(rawPhone.trim().slice(0, 40));

    const existing = savedContractors.find((c) => c.name.toLowerCase() === key);
    if (existing) {
      if (contactName || phone) {
        commitContractors(
          savedContractors.map((c) =>
            c.name.toLowerCase() === key
              ? {
                  name: c.name,
                  ...(contactName || c.contactName
                    ? { contactName: contactName || c.contactName }
                    : {}),
                  ...(phone || c.phone ? { phone: phone || c.phone } : {}),
                }
              : c
          )
        );
      }
      if (selectAfter) handleSelectReplacedBy(existing.name);
    } else {
      const nextEntry: EquipmentContractor = {
        name: cleaned,
        ...(contactName ? { contactName } : {}),
        ...(phone ? { phone } : {}),
      };
      commitContractors([...savedContractors, nextEntry]);
      if (selectAfter) handleSelectReplacedBy(cleaned);
    }

    setNewContractorNameDraft('');
    setNewContractorContactDraft('');
    setNewContractorPhoneDraft('');
  };

  const handleStartEditContractor = (contractor: EquipmentContractor) => {
    setEditingContractorName(contractor.name);
    setEditingContractorNameDraft(contractor.name);
    setEditingContractorContactDraft(contractor.contactName || '');
    setEditingContractorPhoneDraft(contractor.phone || '');
  };

  const handleSaveEditContractor = () => {
    if (!editingContractorName) return;
    const cleanedName = editingContractorNameDraft.trim().slice(0, 80);
    if (!cleanedName) {
      setEditingContractorName(null);
      return;
    }
    const cleanedContact = editingContractorContactDraft.trim().slice(0, 80);
    const cleanedPhone = formatPhoneDisplay(editingContractorPhoneDraft.trim().slice(0, 40));
    const oldKey = editingContractorName.toLowerCase();

    const updatedRecord: EquipmentContractor = {
      name: cleanedName,
      ...(cleanedContact ? { contactName: cleanedContact } : {}),
      ...(cleanedPhone ? { phone: cleanedPhone } : {}),
    };

    const nextList = savedContractors.some((c) => c.name.toLowerCase() === oldKey)
      ? savedContractors.map((c) => (c.name.toLowerCase() === oldKey ? updatedRecord : c))
      : [...savedContractors, updatedRecord];

    commitContractors(nextList);
    if (replacedByInput.trim().toLowerCase() === oldKey) {
      setReplacedByInput(cleanedName);
    }
    setEditingContractorName(null);
    setEditingContractorNameDraft('');
    setEditingContractorContactDraft('');
    setEditingContractorPhoneDraft('');
  };

  const handleDeleteContractor = (name: string) => {
    const key = name.toLowerCase();
    commitContractors(savedContractors.filter((c) => c.name.toLowerCase() !== key));
    if (editingContractorName?.toLowerCase() === key) {
      setEditingContractorName(null);
    }
  };

  const openContractorDirectoryForm = async (existing?: EquipmentContractor) => {
    if (!isUnlocked) {
      const ok = await onRequestUnlock();
      if (!ok) return;
    }
    setContractorCardError(null);
    if (existing) {
      setContractorCardEditOriginal(existing.name);
      setContractorCardName(existing.name);
      setContractorCardContact(existing.contactName || '');
      setContractorCardPhone(existing.phone || '');
    } else {
      setContractorCardEditOriginal(null);
      setContractorCardName('');
      setContractorCardContact('');
      setContractorCardPhone('');
    }
    setContractorCardFormOpen(true);
    window.setTimeout(() => {
      contractorCardFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 20);
  };

  const handleSubmitContractorDirectoryForm = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cleanedName = contractorCardName.trim().slice(0, 80);
    const cleanedContact = contractorCardContact.trim().slice(0, 80);
    const cleanedPhone = formatPhoneDisplay(contractorCardPhone.trim().slice(0, 40));

    if (!cleanedName) {
      setContractorCardError('Please enter a contractor or company name.');
      return;
    }
    if (userOptions.some((u) => u.toLowerCase() === cleanedName.toLowerCase())) {
      setContractorCardError(`"${cleanedName}" is already listed under Users.`);
      return;
    }

    const updatedRecord: EquipmentContractor = {
      name: cleanedName,
      ...(cleanedContact ? { contactName: cleanedContact } : {}),
      ...(cleanedPhone ? { phone: cleanedPhone } : {}),
    };

    if (contractorCardEditOriginal) {
      const origKey = contractorCardEditOriginal.toLowerCase();
      const exists = savedContractors.some((c) => c.name.toLowerCase() === origKey);
      const nextList = exists
        ? savedContractors.map((c) => (c.name.toLowerCase() === origKey ? updatedRecord : c))
        : [...savedContractors, updatedRecord];
      commitContractors(nextList);
    } else {
      const targetKey = cleanedName.toLowerCase();
      const exists = savedContractors.some((c) => c.name.toLowerCase() === targetKey);
      const nextList = exists
        ? savedContractors.map((c) => (c.name.toLowerCase() === targetKey ? updatedRecord : c))
        : [...savedContractors, updatedRecord];
      commitContractors(nextList);
    }

    setContractorCardFormOpen(false);
    setContractorCardEditOriginal(null);
    setContractorCardName('');
    setContractorCardContact('');
    setContractorCardPhone('');
    setContractorCardError(null);
  };

  const handleConfirmDeleteContractor = () => {
    if (!pendingDeleteContractor) return;
    handleDeleteContractor(pendingDeleteContractor.name);
    setPendingDeleteContractor(null);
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

  // Latest entry with a warranty expiration date per equipment ID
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

  const getReceiptForEntry = (entry: EquipmentHistoryRecord): EquipmentReceipt | null => {
    const fromMap = receipts[getEntryReceiptKey(entry.id)];
    if (fromMap) return fromMap;
    if (entry.receiptUrl) {
      const safeUrl = toSafeHttpUrl(entry.receiptUrl);
      if (safeUrl) return { url: safeUrl };
    }
    return null;
  };

  const getReceiptForEquipmentRow = (
    item: EquipmentRosterItem,
    latest?: EquipmentHistoryRecord
  ): { receiptKey: string; receipt: EquipmentReceipt; sourceLabel: string } | null => {
    if (latest) {
      const latestRec = getReceiptForEntry(latest);
      if (latestRec) {
        return {
          receiptKey: getEntryReceiptKey(latest.id),
          receipt: latestRec,
          sourceLabel: `${formatDateOnly(latest.replacedDate)} replacement`,
        };
      }
    }
    const unitRec = receipts[getUnitReceiptKey(item.id)];
    if (unitRec) {
      return {
        receiptKey: getUnitReceiptKey(item.id),
        receipt: unitRec,
        sourceLabel: 'Equipment unit receipt',
      };
    }
    return null;
  };

  const handleReceiptFilePick = async (
    file: File | undefined,
    setter: React.Dispatch<React.SetStateAction<ReceiptDraft>>,
    errorSetter: React.Dispatch<React.SetStateAction<string | null>>
  ) => {
    if (!file) return;
    errorSetter(null);
    try {
      const result = await readReceiptFileAsDataUrl(file);
      setter((prev) => ({
        ...prev,
        dataUrl: result.dataUrl,
        fileName: result.fileName,
        mimeType: result.mimeType,
      }));
    } catch (err) {
      errorSetter(err instanceof Error ? err.message : 'Unable to attach receipt file.');
    }
  };

  const openQuickAttachReceipt = async (
    receiptKey: string,
    title: string,
    subtitle?: string,
    existing?: EquipmentReceipt | null
  ) => {
    if (!isUnlocked) {
      const ok = await onRequestUnlock();
      if (!ok) return;
    }
    setAttachReceiptError(null);
    setAttachReceiptDraft({
      url: existing?.url || '',
      dataUrl: existing?.dataUrl || '',
      fileName: existing?.fileName || '',
      mimeType: existing?.mimeType || '',
    });
    setAttachingReceiptTarget({ receiptKey, title, subtitle });
  };

  const handleSaveQuickReceipt = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!attachingReceiptTarget) return;
    const trimmedUrl = attachReceiptDraft.url.trim();
    if (trimmedUrl && !toSafeHttpUrl(trimmedUrl)) {
      setAttachReceiptError('Receipt link must start with https:// or http://.');
      return;
    }
    upsertReceiptForKey(attachingReceiptTarget.receiptKey, attachReceiptDraft);
    setAttachingReceiptTarget(null);
    setAttachReceiptDraft(EMPTY_RECEIPT_DRAFT);
    setAttachReceiptError(null);
  };

  const openAddEquipmentForm = async (existing?: EquipmentRosterItem) => {
    if (!isUnlocked) {
      const ok = await onRequestUnlock();
      if (!ok) return;
    }
    setFormOpen(false);
    setEditingId(null);
    setNewEquipError(null);
    if (existing) {
      const existingRec = receipts[getUnitReceiptKey(existing.id)];
      setEditingCustomEquipId(existing.id);
      setNewEquipSystem(existing.system);
      setNewEquipBrandModel(existing.brandModel);
      setNewEquipSerialSpecs(existing.serialSpecs || '');
      setNewEquipParts(existing.replacementPartsRest || existing.defaultPart || '');
      setNewEquipBaseline(existing.baselineReplacedText || '');
      setNewEquipReceiptDraft({
        url: existingRec?.url || '',
        dataUrl: existingRec?.dataUrl || '',
        fileName: existingRec?.fileName || '',
        mimeType: existingRec?.mimeType || '',
      });
    } else {
      setEditingCustomEquipId(null);
      setNewEquipSystem('');
      setNewEquipBrandModel('');
      setNewEquipSerialSpecs('');
      setNewEquipParts('');
      setNewEquipBaseline('');
      setNewEquipReceiptDraft(EMPTY_RECEIPT_DRAFT);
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
    const trimmedReceiptUrl = newEquipReceiptDraft.url.trim();

    if (!cleanedSystem) {
      setNewEquipError('Please enter the equipment system name.');
      return;
    }
    if (!cleanedBrand) {
      setNewEquipError('Please enter the brand and model.');
      return;
    }
    if (trimmedReceiptUrl && !toSafeHttpUrl(trimmedReceiptUrl)) {
      setNewEquipError('Receipt link must start with https:// or http://.');
      return;
    }

    const nextId =
      editingCustomEquipId || `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    const nextItem: EquipmentRosterItem = {
      id: nextId,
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
    upsertReceiptForKey(getUnitReceiptKey(nextId), newEquipReceiptDraft);

    setAddEquipFormOpen(false);
    setEditingCustomEquipId(null);
    setNewEquipReceiptDraft(EMPTY_RECEIPT_DRAFT);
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
    setReplReceiptDraft(EMPTY_RECEIPT_DRAFT);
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
    const existingRec = getReceiptForEntry(entry);
    setReplReceiptDraft({
      url: existingRec?.url || '',
      dataUrl: existingRec?.dataUrl || '',
      fileName: existingRec?.fileName || '',
      mimeType: existingRec?.mimeType || '',
    });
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
    const trimmedReceiptUrl = replReceiptDraft.url.trim();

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
    if (trimmedReceiptUrl && !toSafeHttpUrl(trimmedReceiptUrl)) {
      setLocalError('Receipt link must start with https:// or http://.');
      return;
    }

    const rosterItem = fullRoster.find((item) => item.id === equipmentIdInput);
    const equipmentName = rosterItem
      ? `${rosterItem.system} (${rosterItem.brandModel})`
      : equipmentIdInput;

    setLocalError(null);
    const id = editingId || `eq-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const safeReceiptUrl = trimmedReceiptUrl ? toSafeHttpUrl(trimmedReceiptUrl) ?? '' : '';

    const ok = await onSaveReplacement({
      id,
      equipmentId: equipmentIdInput,
      equipmentName,
      partReplaced: cleanedPart,
      replacedDate: cleanedDate,
      replacedBy: cleanedReplacedBy,
      warrantyExpires: cleanedWarranty,
      receiptUrl: safeReceiptUrl,
      notes: notesInput.trim(),
    });
    if (ok) {
      upsertReceiptForKey(getEntryReceiptKey(id), replReceiptDraft);
      if (cleanedReplacedBy) {
        const key = cleanedReplacedBy.toLowerCase();
        const isUser = userOptions.some((u) => u.toLowerCase() === key);
        const alreadySaved = savedContractors.some((c) => c.name.toLowerCase() === key);
        if (!isUser && !alreadySaved && key !== 'sandbox') {
          commitContractors([...savedContractors, { name: cleanedReplacedBy }]);
        }
      }
      setFormOpen(false);
      setEditingId(null);
      setReplacedByOpen(false);
      setIsFilteringReplacedBy(false);
      setEditingContractorName(null);
      setWarrantyExpiresInput('');
      setNotesInput('');
      setReplReceiptDraft(EMPTY_RECEIPT_DRAFT);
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
    if (ok) {
      const entryKey = getEntryReceiptKey(target.id);
      if (receipts[entryKey]) {
        const nextMap = { ...receipts };
        delete nextMap[entryKey];
        commitReceipts(nextMap);
      }
      if (editingId === target.id) {
        setFormOpen(false);
        setEditingId(null);
      }
    }
  };

  const renderReplacedByCell = (name: string) => {
    if (!name) {
      return <span className="cw-equip-no-date">&mdash;</span>;
    }
    const contractor = contractorByLowerName.get(name.toLowerCase());
    const telHref = contractor?.phone ? toTelHref(contractor.phone) : null;

    return (
      <div className="cw-equip-replaced-by-cell">
        <span className="cw-equip-replaced-by">{name}</span>
        {contractor?.contactName && (
          <span className="cw-equip-contractor-sub">{contractor.contactName}</span>
        )}
        {contractor?.phone &&
          (telHref ? (
            <a
              href={telHref}
              className="cw-tel-link"
              title={`Call ${contractor.contactName || contractor.name}`}
            >
              <Phone size={11} aria-hidden="true" />
              {formatPhoneDisplay(contractor.phone)}
            </a>
          ) : (
            <span className="cw-equip-contractor-sub">{contractor.phone}</span>
          ))}
      </div>
    );
  };

  const renderReceiptControl = (
    inputId: string,
    draft: ReceiptDraft,
    setter: React.Dispatch<React.SetStateAction<ReceiptDraft>>,
    errorSetter: React.Dispatch<React.SetStateAction<string | null>>,
    disabled = false
  ) => (
    <div className="cw-receipt-field-stack">
      <div className="cw-receipt-input-row">
        <input
          id={inputId}
          type="url"
          className="cw-edit-input"
          value={draft.url}
          onChange={(e) => setter((prev) => ({ ...prev, url: e.target.value }))}
          placeholder="Paste receipt URL (https://...) or upload photo/PDF"
          maxLength={400}
          disabled={disabled}
        />
        <label className={`cw-receipt-upload-btn${disabled ? ' disabled' : ''}`}>
          <Upload size={13} aria-hidden="true" />
          <span>Upload</span>
          <input
            type="file"
            accept="image/*,application/pdf"
            disabled={disabled}
            onChange={(e) => {
              const file = e.target.files?.[0];
              void handleReceiptFilePick(file, setter, errorSetter);
              e.target.value = '';
            }}
          />
        </label>
      </div>
      {draft.dataUrl && (
        <div className="cw-receipt-attached-chip">
          <Paperclip size={12} aria-hidden="true" />
          <span className="cw-receipt-attached-name">
            {draft.fileName || (draft.mimeType === 'application/pdf' ? 'Receipt.pdf' : 'Receipt photo')}
          </span>
          <button
            type="button"
            className="cw-combobox-icon-btn danger"
            title="Remove uploaded receipt"
            aria-label="Remove uploaded receipt"
            onClick={() =>
              setter((prev) => ({ ...prev, dataUrl: '', fileName: '', mimeType: '' }))
            }
          >
            <X size={12} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="cw-equipment-stack">
      {/* 1. Installed Equipment & Replacement Parts Roster */}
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
                  dates, contractors, warranties, and receipts.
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

                  <div className="cw-edit-field">
                    <label htmlFor="cw-new-eq-receipt">Receipt (optional)</label>
                    {renderReceiptControl(
                      'cw-new-eq-receipt',
                      newEquipReceiptDraft,
                      setNewEquipReceiptDraft,
                      setNewEquipError
                    )}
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
                      setNewEquipReceiptDraft(EMPTY_RECEIPT_DRAFT);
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
                              filteredContractors.map(({ contractor, isSaved }) => {
                                const isSelected =
                                  replacedByInput.trim().toLowerCase() ===
                                  contractor.name.toLowerCase();
                                const isEditingThis =
                                  editingContractorName?.toLowerCase() ===
                                  contractor.name.toLowerCase();
                                const telHref = contractor.phone
                                  ? toTelHref(contractor.phone)
                                  : null;

                                if (isEditingThis) {
                                  return (
                                    <div key={contractor.name} className="cw-combobox-inline-stack">
                                      <input
                                        type="text"
                                        className="cw-combobox-inline-input"
                                        value={editingContractorNameDraft}
                                        onChange={(e) =>
                                          setEditingContractorNameDraft(e.target.value)
                                        }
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
                                        placeholder="Company / Contractor name"
                                        maxLength={80}
                                        autoFocus
                                        aria-label="Edit contractor name"
                                      />
                                      <div className="cw-combobox-inline-split">
                                        <input
                                          type="text"
                                          className="cw-combobox-inline-input"
                                          value={editingContractorContactDraft}
                                          onChange={(e) =>
                                            setEditingContractorContactDraft(e.target.value)
                                          }
                                          onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                              e.preventDefault();
                                              e.stopPropagation();
                                              handleSaveEditContractor();
                                            }
                                          }}
                                          placeholder="Contact name"
                                          maxLength={80}
                                          aria-label="Edit contact person"
                                        />
                                        <input
                                          type="tel"
                                          className="cw-combobox-inline-input"
                                          value={editingContractorPhoneDraft}
                                          onChange={(e) =>
                                            setEditingContractorPhoneDraft(e.target.value)
                                          }
                                          onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                              e.preventDefault();
                                              e.stopPropagation();
                                              handleSaveEditContractor();
                                            }
                                          }}
                                          placeholder="Phone"
                                          maxLength={40}
                                          aria-label="Edit contractor phone"
                                        />
                                      </div>
                                      <div className="cw-combobox-inline-actions">
                                        <button
                                          type="button"
                                          className="cw-combobox-add-btn"
                                          onClick={handleSaveEditContractor}
                                        >
                                          <Check size={12} aria-hidden="true" />
                                          Save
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
                                    </div>
                                  );
                                }

                                return (
                                  <div
                                    key={contractor.name}
                                    className={`cw-combobox-option-row${isSelected ? ' selected' : ''}`}
                                  >
                                    <button
                                      type="button"
                                      role="option"
                                      aria-selected={isSelected}
                                      className="cw-combobox-option-main cw-combobox-contractor-main"
                                      onClick={() => handleSelectReplacedBy(contractor.name)}
                                    >
                                      <span className="cw-combobox-contractor-info">
                                        <span className="cw-combobox-option-text">
                                          {contractor.name}
                                        </span>
                                        {(contractor.contactName || contractor.phone) && (
                                          <span className="cw-combobox-contractor-meta">
                                            {contractor.contactName && (
                                              <span>{contractor.contactName}</span>
                                            )}
                                            {contractor.contactName && contractor.phone && (
                                              <span aria-hidden="true">&middot;</span>
                                            )}
                                            {contractor.phone &&
                                              (telHref ? (
                                                <a
                                                  href={telHref}
                                                  className="cw-tel-link"
                                                  onClick={(e) => e.stopPropagation()}
                                                  title={`Call ${contractor.contactName || contractor.name}`}
                                                >
                                                  <Phone size={10} aria-hidden="true" />
                                                  {formatPhoneDisplay(contractor.phone)}
                                                </a>
                                              ) : (
                                                <span>{contractor.phone}</span>
                                              ))}
                                          </span>
                                        )}
                                      </span>
                                      {isSelected && <Check size={13} aria-hidden="true" />}
                                    </button>
                                    <div className="cw-combobox-option-actions">
                                      <button
                                        type="button"
                                        className="cw-combobox-icon-btn"
                                        title={`Edit ${contractor.name}`}
                                        aria-label={`Edit contractor ${contractor.name}`}
                                        onClick={() => handleStartEditContractor(contractor)}
                                      >
                                        <Pencil size={12} aria-hidden="true" />
                                      </button>
                                      {isSaved && (
                                        <button
                                          type="button"
                                          className="cw-combobox-icon-btn danger"
                                          title={`Remove ${contractor.name}`}
                                          aria-label={`Remove contractor ${contractor.name}`}
                                          onClick={() => handleDeleteContractor(contractor.name)}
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
                              onClick={() => handleAddContractor(trimmedTypedValue, '', '', true)}
                            >
                              <Plus size={13} aria-hidden="true" />
                              Save &ldquo;{trimmedTypedValue}&rdquo; as Contractor
                            </button>
                          )}

                          <div className="cw-combobox-add-block">
                            <div className="cw-combobox-add-row">
                              <input
                                type="text"
                                className="cw-combobox-inline-input"
                                value={newContractorNameDraft}
                                onChange={(e) => setNewContractorNameDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    handleAddContractor(
                                      newContractorNameDraft,
                                      newContractorContactDraft,
                                      newContractorPhoneDraft,
                                      true
                                    );
                                  }
                                }}
                                placeholder="Add new contractor..."
                                maxLength={80}
                                aria-label="New contractor name"
                              />
                              <button
                                type="button"
                                className="cw-combobox-add-btn"
                                disabled={!newContractorNameDraft.trim()}
                                onClick={() =>
                                  handleAddContractor(
                                    newContractorNameDraft,
                                    newContractorContactDraft,
                                    newContractorPhoneDraft,
                                    true
                                  )
                                }
                              >
                                <Plus size={12} aria-hidden="true" />
                                Add
                              </button>
                            </div>
                            {newContractorNameDraft.trim() && (
                              <div className="cw-combobox-inline-split">
                                <input
                                  type="text"
                                  className="cw-combobox-inline-input"
                                  value={newContractorContactDraft}
                                  onChange={(e) => setNewContractorContactDraft(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      handleAddContractor(
                                        newContractorNameDraft,
                                        newContractorContactDraft,
                                        newContractorPhoneDraft,
                                        true
                                      );
                                    }
                                  }}
                                  placeholder="Contact name (optional)"
                                  maxLength={80}
                                  aria-label="New contractor contact name"
                                />
                                <input
                                  type="tel"
                                  className="cw-combobox-inline-input"
                                  value={newContractorPhoneDraft}
                                  onChange={(e) => setNewContractorPhoneDraft(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      handleAddContractor(
                                        newContractorNameDraft,
                                        newContractorContactDraft,
                                        newContractorPhoneDraft,
                                        true
                                      );
                                    }
                                  }}
                                  placeholder="Phone (optional)"
                                  maxLength={40}
                                  aria-label="New contractor phone"
                                />
                              </div>
                            )}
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
                    <label htmlFor="cw-eq-receipt">Receipt (optional)</label>
                    {renderReceiptControl(
                      'cw-eq-receipt',
                      replReceiptDraft,
                      setReplReceiptDraft,
                      setLocalError,
                      isBusy
                    )}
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
                      setReplReceiptDraft(EMPTY_RECEIPT_DRAFT);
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
                  <th>Receipt</th>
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
                  const rowReceipt = getReceiptForEquipmentRow(item, latest);
                  const unitReceipt = receipts[getUnitReceiptKey(item.id)] ?? null;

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
                      <td className="nowrap">{renderReplacedByCell(replacedByText)}</td>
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
                      <td className="nowrap">
                        <div className="cw-equip-receipt-cell">
                          {rowReceipt ? (
                            rowReceipt.receipt.dataUrl ? (
                              <button
                                type="button"
                                className="cw-receipt-view-btn"
                                onClick={() =>
                                  setViewingReceipt({
                                    title: `${item.system} — ${item.brandModel}`,
                                    subtitle: rowReceipt.sourceLabel,
                                    receiptKey: rowReceipt.receiptKey,
                                    receipt: rowReceipt.receipt,
                                  })
                                }
                              >
                                <Receipt size={12} aria-hidden="true" />
                                View Receipt
                              </button>
                            ) : rowReceipt.receipt.url ? (
                              <a
                                href={rowReceipt.receipt.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="cw-receipt-view-btn"
                              >
                                <Receipt size={12} aria-hidden="true" />
                                View Receipt
                                <ExternalLink size={10} aria-hidden="true" />
                              </a>
                            ) : null
                          ) : (
                            <span className="cw-equip-no-date">&mdash;</span>
                          )}
                          {isUnlocked && (
                            <button
                              type="button"
                              className="cw-dose-link-btn"
                              onClick={() => {
                                const targetKey = rowReceipt
                                  ? rowReceipt.receiptKey
                                  : getUnitReceiptKey(item.id);
                                const existingRec = rowReceipt ? rowReceipt.receipt : unitReceipt;
                                void openQuickAttachReceipt(
                                  targetKey,
                                  `${item.system} — ${item.brandModel}`,
                                  rowReceipt?.sourceLabel || 'Equipment unit receipt',
                                  existingRec
                                );
                              }}
                            >
                              <Paperclip size={11} aria-hidden="true" />
                              {rowReceipt ? 'Edit' : 'Add Receipt'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* 2. Equipment Replacement History Log */}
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
                    <th>Receipt</th>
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
                    const entryReceipt = getReceiptForEntry(entry);

                    return (
                      <tr key={entry.id}>
                        <td className="nowrap">
                          <strong>{formatDateOnly(entry.replacedDate)}</strong>
                        </td>
                        <td>{displayEquip}</td>
                        <td>{entry.partReplaced}</td>
                        <td className="nowrap">
                          {renderReplacedByCell(entry.replacedBy || entry.loggedBy || '')}
                        </td>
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
                        <td className="nowrap">
                          {entryReceipt ? (
                            entryReceipt.dataUrl ? (
                              <button
                                type="button"
                                className="cw-receipt-view-btn"
                                onClick={() =>
                                  setViewingReceipt({
                                    title: displayEquip,
                                    subtitle: `${formatDateOnly(entry.replacedDate)} · ${entry.partReplaced}`,
                                    receiptKey: getEntryReceiptKey(entry.id),
                                    receipt: entryReceipt,
                                  })
                                }
                              >
                                <Receipt size={12} aria-hidden="true" />
                                View
                              </button>
                            ) : entryReceipt.url ? (
                              <a
                                href={entryReceipt.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="cw-receipt-view-btn"
                              >
                                <Receipt size={12} aria-hidden="true" />
                                View
                                <ExternalLink size={10} aria-hidden="true" />
                              </a>
                            ) : (
                              '\u2014'
                            )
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

      {/* 3. Contractors & Service Contacts Directory */}
      <div className="cw-sheet-wrap cw-equipment-card">
        <div className="header">
          <div className="cw-rules-header-title">
            <Wrench size={20} aria-hidden="true" />
            <div>
              <h2>Contractors &amp; Service Contacts</h2>
              <p>
                {savedContractors.length}{' '}
                {savedContractors.length === 1 ? 'saved contractor' : 'saved contractors'} &middot;
                Tap any phone number to auto-dial
              </p>
            </div>
          </div>
          <div className="cw-header-actions">
            {isUnlocked && (
              <button
                type="button"
                className="cw-sheet-open-btn cw-equip-add-btn"
                onClick={() => {
                  void openContractorDirectoryForm();
                }}
              >
                <Plus size={14} aria-hidden="true" />
                Add Contractor
              </button>
            )}
          </div>
        </div>

        <div className="panel">
          {contractorCardFormOpen && isUnlocked && (
            <div ref={contractorCardFormRef} className="cw-equip-form-card">
              <div className="cw-equip-form-header">
                <h2>
                  {contractorCardEditOriginal ? 'Edit Contractor Contact' : 'Add Contractor Contact'}
                </h2>
                <p>
                  Available in the Replaced By dropdown and displays clickable auto-dial phone
                  numbers across the Equipment tab.
                </p>
              </div>
              <form onSubmit={handleSubmitContractorDirectoryForm}>
                <div className="cw-edit-grid cw-equip-form-grid">
                  <div className="cw-edit-field">
                    <label htmlFor="cw-ctr-name">Contractor / Company</label>
                    <input
                      id="cw-ctr-name"
                      type="text"
                      className="cw-edit-input"
                      value={contractorCardName}
                      onChange={(e) => setContractorCardName(e.target.value)}
                      placeholder="e.g. Desert Oasis Pool Service"
                      maxLength={80}
                      required
                    />
                  </div>
                  <div className="cw-edit-field">
                    <label htmlFor="cw-ctr-contact">Contact Person (optional)</label>
                    <input
                      id="cw-ctr-contact"
                      type="text"
                      className="cw-edit-input"
                      value={contractorCardContact}
                      onChange={(e) => setContractorCardContact(e.target.value)}
                      placeholder="e.g. Mike Rivera"
                      maxLength={80}
                    />
                  </div>
                  <div className="cw-edit-field">
                    <label htmlFor="cw-ctr-phone">Phone Number (optional)</label>
                    <input
                      id="cw-ctr-phone"
                      type="tel"
                      className="cw-edit-input"
                      value={contractorCardPhone}
                      onChange={(e) => setContractorCardPhone(e.target.value)}
                      placeholder="e.g. (702) 555-0148"
                      maxLength={40}
                    />
                  </div>
                </div>

                {contractorCardError && (
                  <div className="cw-dose-inline-error" role="alert">
                    {contractorCardError}
                  </div>
                )}

                <div className="cw-edit-form-actions">
                  <button
                    type="button"
                    className="cw-refresh-btn"
                    onClick={() => {
                      setContractorCardFormOpen(false);
                      setContractorCardEditOriginal(null);
                      setContractorCardError(null);
                    }}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="cw-btn-primary">
                    {contractorCardEditOriginal ? 'Update Contractor' : 'Save Contractor'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {savedContractors.length === 0 ? (
            <div className="cw-equip-empty-history">
              <p>
                {isUnlocked
                  ? 'No contractors saved yet. Click Add Contractor above (or add one inside the Replaced By dropdown) to store contact names and one-tap phone numbers.'
                  : 'No contractors saved yet.'}
              </p>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="cw-roster-table cw-history-table">
                <thead>
                  <tr>
                    <th>Contractor / Company</th>
                    <th>Contact Person</th>
                    <th>Phone</th>
                    {isUnlocked && <th className="cw-history-actions-col">Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {savedContractors.map((contractor) => {
                    const telHref = contractor.phone ? toTelHref(contractor.phone) : null;
                    return (
                      <tr key={contractor.name}>
                        <td>
                          <strong>{contractor.name}</strong>
                        </td>
                        <td>{contractor.contactName || '\u2014'}</td>
                        <td className="nowrap">
                          {contractor.phone ? (
                            telHref ? (
                              <a
                                href={telHref}
                                className="cw-tel-link cw-tel-link-pill"
                                title={`Call ${contractor.contactName || contractor.name}`}
                              >
                                <Phone size={12} aria-hidden="true" />
                                {formatPhoneDisplay(contractor.phone)}
                              </a>
                            ) : (
                              contractor.phone
                            )
                          ) : (
                            '\u2014'
                          )}
                        </td>
                        {isUnlocked && (
                          <td className="nowrap cw-history-actions-col">
                            <div className="cw-dose-completed-actions">
                              <button
                                type="button"
                                className="cw-dose-link-btn"
                                onClick={() => {
                                  void openContractorDirectoryForm(contractor);
                                }}
                              >
                                <Pencil size={12} aria-hidden="true" />
                                Edit
                              </button>
                              <button
                                type="button"
                                className="cw-dose-link-btn danger"
                                onClick={() => setPendingDeleteContractor(contractor)}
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

      {/* Receipt Preview Modal */}
      {viewingReceipt && (
        <div
          className="cw-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Receipt for ${viewingReceipt.title}`}
          onClick={() => setViewingReceipt(null)}
        >
          <div
            className="cw-modal-card cw-receipt-modal-card"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="cw-receipt-modal-header">
              <div>
                <h3 className="cw-modal-title">{viewingReceipt.title}</h3>
                {viewingReceipt.subtitle && (
                  <p className="cw-receipt-modal-sub">{viewingReceipt.subtitle}</p>
                )}
              </div>
              <button
                type="button"
                className="cw-combobox-icon-btn"
                aria-label="Close receipt viewer"
                onClick={() => setViewingReceipt(null)}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            <div className="cw-receipt-modal-body">
              {viewingReceipt.receipt.dataUrl ? (
                viewingReceipt.receipt.mimeType === 'application/pdf' ||
                viewingReceipt.receipt.dataUrl.startsWith('data:application/pdf') ? (
                  <div className="cw-receipt-pdf-wrap">
                    <iframe
                      src={viewingReceipt.receipt.dataUrl}
                      title={viewingReceipt.receipt.fileName || 'Receipt PDF'}
                      className="cw-receipt-pdf-frame"
                    />
                    <div className="cw-receipt-pdf-fallback">
                      <FileText size={16} aria-hidden="true" />
                      <span>{viewingReceipt.receipt.fileName || 'Receipt.pdf'}</span>
                    </div>
                  </div>
                ) : (
                  <img
                    src={viewingReceipt.receipt.dataUrl}
                    alt={viewingReceipt.receipt.fileName || `Receipt for ${viewingReceipt.title}`}
                    className="cw-receipt-preview-img"
                  />
                )
              ) : null}

              {viewingReceipt.receipt.url && (
                <div className="cw-receipt-url-box">
                  <a
                    href={viewingReceipt.receipt.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="cw-receipt-view-btn"
                  >
                    <ExternalLink size={12} aria-hidden="true" />
                    Open Receipt Link
                  </a>
                </div>
              )}
            </div>

            <div className="cw-modal-actions">
              {viewingReceipt.receipt.dataUrl && (
                <a
                  href={viewingReceipt.receipt.dataUrl}
                  download={
                    viewingReceipt.receipt.fileName ||
                    (viewingReceipt.receipt.mimeType === 'application/pdf'
                      ? 'receipt.pdf'
                      : 'receipt.jpg')
                  }
                  className="cw-refresh-btn cw-receipt-download-btn"
                >
                  <Download size={13} aria-hidden="true" />
                  Download
                </a>
              )}
              {isUnlocked && (
                <button
                  type="button"
                  className="cw-refresh-btn"
                  onClick={() => {
                    const current = viewingReceipt;
                    setViewingReceipt(null);
                    void openQuickAttachReceipt(
                      current.receiptKey,
                      current.title,
                      current.subtitle,
                      current.receipt
                    );
                  }}
                >
                  Edit Receipt
                </button>
              )}
              <button
                type="button"
                className="cw-btn-primary"
                onClick={() => setViewingReceipt(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Attach / Edit Receipt Modal */}
      {attachingReceiptTarget && isUnlocked && (
        <div
          className="cw-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Attach receipt for ${attachingReceiptTarget.title}`}
          onClick={() => setAttachingReceiptTarget(null)}
        >
          <div className="cw-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="cw-receipt-modal-header">
              <div>
                <h3 className="cw-modal-title">Equipment Receipt</h3>
                <p className="cw-receipt-modal-sub">
                  {attachingReceiptTarget.title}
                  {attachingReceiptTarget.subtitle ? ` · ${attachingReceiptTarget.subtitle}` : ''}
                </p>
              </div>
              <button
                type="button"
                className="cw-combobox-icon-btn"
                aria-label="Close attach receipt modal"
                onClick={() => setAttachingReceiptTarget(null)}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSaveQuickReceipt}>
              <div className="cw-edit-field" style={{ marginTop: 10 }}>
                <label htmlFor="cw-quick-receipt-input">Receipt Link or Photo / PDF</label>
                {renderReceiptControl(
                  'cw-quick-receipt-input',
                  attachReceiptDraft,
                  setAttachReceiptDraft,
                  setAttachReceiptError
                )}
              </div>

              {attachReceiptError && (
                <div className="cw-dose-inline-error" role="alert" style={{ marginTop: 8 }}>
                  {attachReceiptError}
                </div>
              )}

              <div className="cw-modal-actions" style={{ marginTop: 14 }}>
                {(attachReceiptDraft.url || attachReceiptDraft.dataUrl) && (
                  <button
                    type="button"
                    className="cw-dose-link-btn danger"
                    onClick={() => setAttachReceiptDraft(EMPTY_RECEIPT_DRAFT)}
                  >
                    <Trash2 size={12} aria-hidden="true" />
                    Clear Receipt
                  </button>
                )}
                <button
                  type="button"
                  className="cw-refresh-btn"
                  onClick={() => setAttachingReceiptTarget(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="cw-btn-primary">
                  Save Receipt
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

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

      <ConfirmModal
        open={Boolean(pendingDeleteContractor)}
        message={
          pendingDeleteContractor
            ? `Remove "${pendingDeleteContractor.name}" from saved Contractors?`
            : ''
        }
        confirmLabel="Remove Contractor"
        onConfirm={handleConfirmDeleteContractor}
        onCancel={() => setPendingDeleteContractor(null)}
      />
    </div>
  );
}
