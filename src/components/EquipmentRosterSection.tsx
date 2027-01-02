import { useMemo, useRef, useState } from 'react';
import { Calendar, History, Pencil, Plus, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react';
import type { EquipmentHistoryRecord } from '../services/reorderApi';
import { POOL_TIME_ZONE } from '../utils/time';
import { ConfirmModal } from './PortalModals';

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

  const [filterEquipmentId, setFilterEquipmentId] = useState<string>('all');
  const [pendingDelete, setPendingDelete] = useState<EquipmentHistoryRecord | null>(null);
  const todayPacific = useMemo(() => getTodayPacificDateInput(), []);

  const formCardRef = useRef<HTMLDivElement | null>(null);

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

  const openLogForm = async (item: EquipmentRosterItem) => {
    if (!isUnlocked) {
      const ok = await onRequestUnlock();
      if (!ok) return;
    }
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
      const found = EQUIPMENT_ROSTER.find((e) => e.id === nextId);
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

    const rosterItem = EQUIPMENT_ROSTER.find((item) => item.id === equipmentIdInput);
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
      setFormOpen(false);
      setEditingId(null);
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
                      {EQUIPMENT_ROSTER.map((item) => (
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

                  <div className="cw-edit-field">
                    <label htmlFor="cw-eq-replaced-by">Replaced By</label>
                    <input
                      id="cw-eq-replaced-by"
                      type="text"
                      list="cw-eq-replaced-by-options"
                      className="cw-edit-input"
                      value={replacedByInput}
                      onChange={(e) => setReplacedByInput(e.target.value)}
                      placeholder="e.g. Dave, Tim, Paul, or Pool Tech"
                      maxLength={80}
                      disabled={isBusy}
                    />
                    <datalist id="cw-eq-replaced-by-options">
                      <option value="Dave" />
                      <option value="Tim" />
                      <option value="Paul" />
                    </datalist>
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
                {EQUIPMENT_ROSTER.map((item) => {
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
                        <strong>{item.system}</strong>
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
                      <td>{item.serialSpecs}</td>
                      <td>
                        {item.replacementPartsBold && <strong>{item.replacementPartsBold}</strong>}
                        {item.replacementPartsRest}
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
                {EQUIPMENT_ROSTER.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.system}
                  </option>
                ))}
              </select>
            </label>
            {isUnlocked && (
              <button
                type="button"
                className="cw-sheet-open-btn cw-equip-add-btn"
                disabled={isBusy}
                onClick={() => {
                  const defaultItem =
                    EQUIPMENT_ROSTER.find((e) => e.id === filterEquipmentId) ?? EQUIPMENT_ROSTER[0];
                  void openLogForm(defaultItem);
                }}
              >
                <Plus size={14} aria-hidden="true" />
                Log Replacement
              </button>
            )}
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
                    const matched = EQUIPMENT_ROSTER.find((e) => e.id === entry.equipmentId);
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
    </div>
  );
}
