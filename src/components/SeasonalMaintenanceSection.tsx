import { useMemo, useState } from 'react';
import { Check, CheckCircle2, Clock, Pencil, RotateCcw, ShieldAlert } from 'lucide-react';
import type { MaintenanceCompletionRecord } from '../services/reorderApi';
import {
  formatPoolTimestamp,
  pacificDateTimeLocalToISO,
  POOL_TIME_ZONE,
  toPacificDateTimeLocalValue,
} from '../utils/time';
import { PrintButton } from './PrintButton';

export interface SeasonalTaskItem {
  id: string;
  title: string;
  description: string;
  cadence?: string;
}

export interface SeasonGroup {
  id: string;
  title: string;
  months: string;
  badgeClass: string;
  tasks: SeasonalTaskItem[];
}

export const SEASONAL_MAINTENANCE_GROUPS: SeasonGroup[] = [
  {
    id: 'spring',
    title: 'Spring',
    months: 'March / April',
    badgeClass: 'cw-season-spring',
    tasks: [
      {
        id: 'spring-filter-rinse',
        title: 'Tear down and hose off filter cartridges',
        description: 'Tear down and hose off all 4 Jandy R0554600 filter cartridges.',
        cadence: 'Twice yearly',
      },
      {
        id: 'spring-uv-sleeve',
        title: 'Wipe JAOPX200 UV quartz sleeve',
        description: 'Wipe mineral film off the JAOPX200 UV quartz sleeve.',
        cadence: 'Spring & Fall',
      },
      {
        id: 'spring-uv-lamps',
        title: 'Replace both Kit R0991800 UV-C lamps',
        description: 'Replace both Kit R0991800 UV-C lamps every 12–18 months.',
        cadence: 'Every 12–18 mo',
      },
      {
        id: 'spring-ozone-check-valve',
        title: 'Swap one-way ozone check valve',
        description: 'Swap the one-way ozone check valve on the JAOPX200 AOP system.',
        cadence: 'Annually',
      },
    ],
  },
  {
    id: 'late-spring',
    title: 'Late Spring',
    months: 'May',
    badgeClass: 'cw-season-late-spring',
    tasks: [
      {
        id: 'late-spring-cya',
        title: 'Resume CYA monitoring & boost stabilizer',
        description:
          'Resume watching CYA once water warms past 65°F–70°F; add 1.5–2 quarts liquid stabilizer (or ~1.1–1.7 lbs granular CYA) to bump CYA from ~30 ppm up to 40–45 ppm.',
        cadence: 'Seasonal',
      },
      {
        id: 'late-spring-borates',
        title: 'Verify borates with test strips & top off if diluted',
        description:
          'Verify borates with test strips and top off (~1.8 cups boric acid per 1 ppm needed) only if diluted.',
        cadence: 'Annually',
      },
    ],
  },
  {
    id: 'summer',
    title: 'Summer',
    months: 'June – August',
    badgeClass: 'cw-season-summer',
    tasks: [
      {
        id: 'summer-clean-mode',
        title: 'Verify afternoon Clean Mode window (3:30 PM – 4:30 PM)',
        description:
          'Keep afternoon Clean Mode running 3:30 PM – 4:30 PM to cover the 4:00 PM WaterGuru test.',
        cadence: 'Summer schedule',
      },
      {
        id: 'summer-spillover',
        title: 'Restrict spa-to-pool spillover to Clean Mode',
        description:
          'Run spa-to-pool spillover only during Clean Mode to prevent rapid pH climb.',
        cadence: 'Summer schedule',
      },
    ],
  },
  {
    id: 'fall',
    title: 'Fall',
    months: 'October',
    badgeClass: 'cw-season-fall',
    tasks: [
      {
        id: 'fall-uv-sleeve',
        title: 'Wipe UV quartz sleeve after peak summer evaporation',
        description: 'Wipe the JAOPX200 UV quartz sleeve after peak summer evaporation.',
        cadence: 'Spring & Fall',
      },
      {
        id: 'fall-filter-rinse',
        title: 'Hose off all 4 filter cartridges',
        description: 'Tear down and hose off all 4 Jandy R0554600 filter cartridges.',
        cadence: 'Twice yearly',
      },
      {
        id: 'fall-heater-test',
        title: 'Test-fire Jandy JXiQ400NK heater',
        description:
          'Test-fire the Jandy JXiQ400NK 400,000 BTU natural gas heater before cooler evenings.',
        cadence: 'Annually',
      },
    ],
  },
  {
    id: 'winter',
    title: 'Winter',
    months: 'November – February',
    badgeClass: 'cw-season-winter',
    tasks: [
      {
        id: 'winter-backup-battery',
        title: 'Replace AquaLink RS 9V lithium backup battery',
        description:
          'Replace the 9V lithium backup battery inside the AquaLink RS (6612F) Power Center annually.',
        cadence: 'Annually',
      },
      {
        id: 'winter-pump-seals',
        title: 'Inspect pump seals for cold-night drips',
        description:
          'Inspect Hayward SP3220Z1ECM3 wet-end shaft seal and housing O-rings for cold-night drips.',
        cadence: 'Winter check',
      },
    ],
  },
];

const MANDATORY_HARDWARE_RULES = [
  {
    title: 'Heater Cooldown Window',
    detail:
      'Turn off the JXiQ400NK heater 10–15 minutes before stopping high-speed pump circulation.',
  },
  {
    title: 'Pre-Dilute Chemicals Separately',
    detail: 'Pre-dilute every chemical separately in a 5-gallon bucket of pool water first.',
  },
  {
    title: 'Separate Acid & Chlorine Additions',
    detail: 'Wait 30 minutes between acid and chlorine additions.',
  },
];

function getCurrentPacificYear(): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: POOL_TIME_ZONE,
      year: 'numeric',
    }).formatToParts(new Date());
    const yearStr = parts.find((p) => p.type === 'year')?.value;
    const parsed = yearStr ? parseInt(yearStr, 10) : NaN;
    if (Number.isFinite(parsed) && parsed >= 2020) return parsed;
  } catch {
    // Fallback below
  }
  return new Date().getFullYear();
}

interface SeasonalMaintenanceSectionProps {
  completions: MaintenanceCompletionRecord[];
  isUnlocked: boolean;
  isBusy: boolean;
  statusMessage: { text: string; isError: boolean } | null;
  onRequestUnlock: () => Promise<boolean>;
  onSaveTask: (params: {
    year: number;
    taskId: string;
    season: string;
    taskTitle: string;
    completedAtISO: string;
    notes: string;
  }) => Promise<boolean>;
  onUndoTask: (params: {
    year: number;
    taskId: string;
    season: string;
    taskTitle: string;
  }) => Promise<boolean>;
  onNavigateEquipment?: () => void;
}

export function SeasonalMaintenanceSection({
  completions,
  isUnlocked,
  isBusy,
  statusMessage,
  onRequestUnlock,
  onSaveTask,
  onUndoTask,
  onNavigateEquipment,
}: SeasonalMaintenanceSectionProps) {
  const currentYear = useMemo(() => getCurrentPacificYear(), []);
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [dateTimeVal, setDateTimeVal] = useState<string>(() =>
    toPacificDateTimeLocalValue(new Date())
  );
  const [notesVal, setNotesVal] = useState<string>('');
  const [localError, setLocalError] = useState<string | null>(null);

  const availableYears = useMemo(() => {
    const set = new Set<number>([currentYear - 1, currentYear, currentYear + 1]);
    for (const rec of completions) {
      if (Number.isFinite(rec.year) && rec.year >= 2020) {
        set.add(rec.year);
      }
    }
    return Array.from(set).sort((a, b) => b - a);
  }, [completions, currentYear]);

  const completionsForYear = useMemo(() => {
    const map = new Map<string, MaintenanceCompletionRecord>();
    for (const rec of completions) {
      if (rec.year === selectedYear) {
        map.set(rec.taskId, rec);
      }
    }
    return map;
  }, [completions, selectedYear]);

  const totalTasks = useMemo(
    () => SEASONAL_MAINTENANCE_GROUPS.reduce((sum, group) => sum + group.tasks.length, 0),
    []
  );
  const completedCount = useMemo(() => {
    let count = 0;
    for (const group of SEASONAL_MAINTENANCE_GROUPS) {
      for (const task of group.tasks) {
        if (completionsForYear.has(task.id)) count += 1;
      }
    }
    return count;
  }, [completionsForYear]);

  const handleOpenEditor = async (task: SeasonalTaskItem, existing?: MaintenanceCompletionRecord) => {
    if (!isUnlocked) {
      const ok = await onRequestUnlock();
      if (!ok) return;
    }
    setLocalError(null);
    setDateTimeVal(toPacificDateTimeLocalValue(existing ? existing.completedAtISO : new Date()));
    setNotesVal(existing?.notes ?? '');
    setEditingTaskId(task.id);
  };

  const handleSave = async (group: SeasonGroup, task: SeasonalTaskItem) => {
    const iso = pacificDateTimeLocalToISO(dateTimeVal);
    if (!iso) {
      setLocalError('Please enter a valid Pacific Time date and time.');
      return;
    }
    setLocalError(null);
    const ok = await onSaveTask({
      year: selectedYear,
      taskId: task.id,
      season: `${group.title} (${group.months})`,
      taskTitle: task.title,
      completedAtISO: iso,
      notes: notesVal.trim(),
    });
    if (ok) {
      setEditingTaskId(null);
      setNotesVal('');
    }
  };

  const handleUndo = async (group: SeasonGroup, task: SeasonalTaskItem) => {
    if (!isUnlocked) {
      const ok = await onRequestUnlock();
      if (!ok) return;
    }
    setLocalError(null);
    const ok = await onUndoTask({
      year: selectedYear,
      taskId: task.id,
      season: `${group.title} (${group.months})`,
      taskTitle: task.title,
    });
    if (ok && editingTaskId === task.id) {
      setEditingTaskId(null);
    }
  };

  return (
    <div className="cw-maint-stack">
      <div className="cw-sheet-wrap cw-equipment-card">
        <div className="header">
          <div>
            <h1>Seasonal Maintenance Calendar</h1>
            <p>
              Backyard Pool &middot; 13,440 gal &middot; {completedCount} of {totalTasks} tasks
              completed for {selectedYear} &middot; Las Vegas time (PST/PDT)
            </p>
          </div>
          <div className="cw-header-actions">
            <label className="cw-maint-year-picker">
              <span className="cw-maint-year-label">Year</span>
              <select
                aria-label="Select maintenance year"
                value={selectedYear}
                onChange={(e) => {
                  setSelectedYear(Number(e.target.value));
                  setEditingTaskId(null);
                  setLocalError(null);
                }}
              >
                {availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </label>
            {onNavigateEquipment && (
              <button
                type="button"
                className="cw-sheet-open-btn"
                onClick={onNavigateEquipment}
              >
                Equipment Roster
              </button>
            )}
            <PrintButton variant="light" label="Print Maintenance" />
          </div>
        </div>

        <div className="panel cw-maint-panel">
          {statusMessage && (
            <div
              role="status"
              className={`cw-status-banner${statusMessage.isError ? ' error' : ''}`}
            >
              {statusMessage.text}
            </div>
          )}

          <div className="cw-maint-groups">
            {SEASONAL_MAINTENANCE_GROUPS.map((group) => {
              const groupDone = group.tasks.filter((t) => completionsForYear.has(t.id)).length;
              return (
                <section key={group.id} className="cw-maint-season-block">
                  <div className="cw-maint-season-header">
                    <div className="cw-maint-season-title-row">
                      <span className={`cw-season-badge ${group.badgeClass}`}>{group.title}</span>
                      <h2>{group.months}</h2>
                    </div>
                    <span className="cw-maint-season-count">
                      {groupDone} / {group.tasks.length} complete
                    </span>
                  </div>

                  <div className="cw-maint-task-list">
                    {group.tasks.map((task) => {
                      const completion = completionsForYear.get(task.id);
                      const isEditing = editingTaskId === task.id;
                      const completedLabel = completion
                        ? formatPoolTimestamp(completion.completedAtISO, completion.completedAtISO)
                        : '';

                      return (
                        <div
                          key={task.id}
                          className={`cw-maint-task-card${completion ? ' completed' : ''}`}
                        >
                          <div className="cw-maint-task-main">
                            <div className="cw-maint-task-head">
                              <div className="cw-maint-task-title-wrap">
                                <span className="cw-maint-task-title">{task.title}</span>
                                {task.cadence && (
                                  <span className="cw-maint-cadence">{task.cadence}</span>
                                )}
                              </div>

                              {!isEditing && !completion && (
                                <button
                                  type="button"
                                  className="cw-mark-complete-btn cw-maint-action-btn"
                                  disabled={isBusy}
                                  onClick={() => {
                                    void handleOpenEditor(task);
                                  }}
                                >
                                  <Check size={13} aria-hidden="true" />
                                  Mark Complete
                                </button>
                              )}
                            </div>

                            <p className="cw-maint-task-desc">{task.description}</p>

                            {completion && !isEditing && (
                              <div className="cw-maint-completed-row">
                                <span className="cw-dose-completed-badge">
                                  <CheckCircle2 size={14} aria-hidden="true" />
                                  <span>
                                    Completed &middot; {completedLabel}
                                    {completion.completedBy
                                      ? ` \u00b7 by ${completion.completedBy}`
                                      : ''}
                                  </span>
                                </span>
                                <div className="cw-dose-completed-actions">
                                  <button
                                    type="button"
                                    className="cw-dose-link-btn"
                                    disabled={isBusy}
                                    onClick={() => {
                                      void handleOpenEditor(task, completion);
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
                                      void handleUndo(group, task);
                                    }}
                                  >
                                    <RotateCcw size={12} aria-hidden="true" />
                                    Undo
                                  </button>
                                </div>
                              </div>
                            )}

                            {completion?.notes && !isEditing && (
                              <div className="cw-maint-note-display">Note: {completion.notes}</div>
                            )}

                            {isEditing && (
                              <form
                                className="cw-maint-inline-form"
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  void handleSave(group, task);
                                }}
                              >
                                <div className="cw-maint-inline-fields">
                                  <label className="cw-dose-inline-label">
                                    <Clock size={13} aria-hidden="true" />
                                    <span>Completed (PT)</span>
                                    <input
                                      type="datetime-local"
                                      className="cw-dose-datetime-input"
                                      value={dateTimeVal}
                                      onChange={(e) => setDateTimeVal(e.target.value)}
                                      disabled={isBusy}
                                      required
                                    />
                                  </label>
                                  <input
                                    type="text"
                                    className="cw-maint-note-input"
                                    value={notesVal}
                                    onChange={(e) => setNotesVal(e.target.value)}
                                    placeholder="Optional note (e.g. part brand, strip reading)"
                                    maxLength={180}
                                    disabled={isBusy}
                                  />
                                </div>
                                <div className="cw-dose-inline-actions">
                                  <button
                                    type="submit"
                                    className="cw-dose-save-btn"
                                    disabled={isBusy}
                                  >
                                    {isBusy ? 'Saving...' : 'Save'}
                                  </button>
                                  <button
                                    type="button"
                                    className="cw-dose-cancel-btn"
                                    disabled={isBusy}
                                    onClick={() => {
                                      setEditingTaskId(null);
                                      setLocalError(null);
                                    }}
                                  >
                                    Cancel
                                  </button>
                                </div>
                                {localError && (
                                  <div className="cw-dose-inline-error" role="alert">
                                    {localError}
                                  </div>
                                )}
                              </form>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      </div>

      <div className="cw-sheet-wrap cw-equipment-card cw-rules-card">
        <div className="header cw-rules-header">
          <div className="cw-rules-header-title">
            <ShieldAlert size={20} aria-hidden="true" />
            <div>
              <h2>Mandatory Hardware &amp; Chemical Safety Rules</h2>
              <p>Always follow these protection rules during equipment operation and dosing.</p>
            </div>
          </div>
        </div>
        <div className="panel cw-seasonal-panel">
          <ul className="cw-seasonal-list">
            {MANDATORY_HARDWARE_RULES.map((rule) => (
              <li key={rule.title}>
                <strong>{rule.title}:</strong> {rule.detail}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
