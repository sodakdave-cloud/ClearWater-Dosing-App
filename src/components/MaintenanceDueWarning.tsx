import { useState } from 'react';
import { AlertTriangle, BellOff, ChevronDown, ChevronUp, Wrench } from 'lucide-react';
import type { MaintenanceDueEvaluation } from '../utils/maintenanceReminders';

interface MaintenanceDueWarningProps {
  dueItems: MaintenanceDueEvaluation[];
  overdueCount: number;
  onOpenMaintenance: () => void;
  onSnoozeTask?: (taskId: string, days: number) => void;
}

export function MaintenanceDueWarning({
  dueItems,
  overdueCount,
  onOpenMaintenance,
  onSnoozeTask,
}: MaintenanceDueWarningProps) {
  const [expanded, setExpanded] = useState(false);

  if (!dueItems.length) return null;

  const total = dueItems.length;
  const hasOverdue = overdueCount > 0;
  const firstTask = dueItems[0];
  const headline = hasOverdue
    ? `Maintenance ${overdueCount === total ? 'Overdue' : 'Due'} (${total} ${total === 1 ? 'item' : 'items'})`
    : `Maintenance Due (${total} ${total === 1 ? 'item' : 'items'})`;

  const previewText =
    total === 1
      ? `${firstTask.taskTitle} (${firstTask.badgeText})`
      : `${firstTask.taskTitle} + ${total - 1} more`;

  return (
    <div
      className={`cw-maint-due-banner${hasOverdue ? ' is-overdue' : ''}`}
      role="region"
      aria-label="Maintenance due reminder"
    >
      <div className="cw-maint-due-top">
        <button
          type="button"
          className="cw-maint-due-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
        >
          <span className="cw-maint-due-icon-badge" aria-hidden="true">
            <AlertTriangle size={18} strokeWidth={2.4} />
          </span>
          <span className="cw-maint-due-text">
            <strong className="cw-maint-due-headline">{headline}</strong>
            <span className="cw-maint-due-preview">{previewText}</span>
          </span>
          <span className="cw-maint-due-chevron" aria-hidden="true">
            {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </span>
        </button>

        <button
          type="button"
          className="cw-maint-due-open-btn"
          onClick={onOpenMaintenance}
        >
          <Wrench size={13} aria-hidden="true" />
          <span>Maintenance</span>
        </button>
      </div>

      {expanded && (
        <div className="cw-maint-due-list">
          {dueItems.map((item) => (
            <div key={item.taskId} className="cw-maint-due-item">
              <div className="cw-maint-due-item-main">
                <div className="cw-maint-due-item-title-row">
                  <span
                    className={`cw-maint-status-pill ${item.status === 'overdue' ? 'is-overdue' : 'is-due'}`}
                  >
                    {item.badgeText}
                  </span>
                  <strong className="cw-maint-due-item-title">{item.taskTitle}</strong>
                </div>
                <div className="cw-maint-due-item-detail">{item.detailText}</div>
              </div>
              <div className="cw-maint-due-item-actions">
                {onSnoozeTask && (
                  <button
                    type="button"
                    className="cw-maint-snooze-btn"
                    title="Snooze reminder for 7 days"
                    onClick={() => onSnoozeTask(item.taskId, 7)}
                  >
                    <BellOff size={12} aria-hidden="true" />
                    <span>Snooze 7d</span>
                  </button>
                )}
                <button
                  type="button"
                  className="cw-maint-go-btn"
                  onClick={onOpenMaintenance}
                >
                  View Task
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
