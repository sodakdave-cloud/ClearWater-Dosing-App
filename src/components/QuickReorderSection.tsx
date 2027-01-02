import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  isAuthFailureError,
  isForbiddenAdminError,
  type AuthCredential,
  type ReorderLinkItem,
  saveReorderLinksAction,
  verifyPasscodeAction,
} from '../services/reorderApi';
import { toSafeHttpUrl } from '../utils/sanitize';
import { isAdminSession, type EditorSession } from '../utils/editorSession';
import { ConfirmModal, PasscodeModal } from './PortalModals';

interface QuickReorderSectionProps {
  links: ReorderLinkItem[] | null;
  isActive: boolean;
  isSandbox?: boolean;
  sandboxModeLabel?: string;
  onLinksChange: (nextLinks: ReorderLinkItem[]) => void;
  editorSession: EditorSession | null;
  onUnlockSession: (session: EditorSession) => void;
  onLockSession: () => void;
}

export function QuickReorderSection({
  links,
  isActive,
  isSandbox = false,
  sandboxModeLabel = 'Sandbox mode',
  onLinksChange,
  editorSession,
  onUnlockSession,
  onLockSession,
}: QuickReorderSectionProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);

  const [categoryInput, setCategoryInput] = useState('');
  const [labelInput, setLabelInput] = useState('');
  const [urlInput, setUrlInput] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ text: string; isError: boolean } | null>(null);

  // Drag-and-drop visual state
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; after: boolean } | null>(null);

  // Promise-based modal state
  const [passcodeModalOpen, setPasscodeModalOpen] = useState(false);
  const passcodeResolverRef = useRef<((session: EditorSession | null) => void) | null>(null);

  const [confirmModalState, setConfirmModalState] = useState<{
    open: boolean;
    message: string;
  }>({ open: false, message: '' });
  const confirmResolverRef = useRef<((confirmed: boolean) => void) | null>(null);

  const formCardRef = useRef<HTMLDivElement | null>(null);
  const firstInputRef = useRef<HTMLInputElement | null>(null);

  const items = useMemo(() => links ?? [], [links]);

  const resetForm = useCallback(() => {
    setEditingItemId(null);
    setCategoryInput('');
    setLabelInput('');
    setUrlInput('');
    setIsFormOpen(false);
  }, []);

  const exitEditMode = useCallback(() => {
    setIsEditing(false);
    resetForm();
    setDraggedId(null);
    setDropTarget(null);
    document.body.classList.remove('cw-reorder-editing');
  }, [resetForm]);

  // Keep body.cw-reorder-editing class strictly in sync with isEditing
  useEffect(() => {
    document.body.classList.toggle('cw-reorder-editing', isEditing);
    return () => {
      document.body.classList.remove('cw-reorder-editing');
    };
  }, [isEditing]);

  const hasAdminAccess = isAdminSession(editorSession);
  const canShowEditButton = hasAdminAccess;

  // Auto-exit edit mode whenever the user navigates away from this tab or loses Admin access
  useEffect(() => {
    if ((!isActive || !hasAdminAccess) && isEditing) {
      exitEditMode();
    }
  }, [isActive, hasAdminAccess, isEditing, exitEditMode]);

  const promptForPasscode = useCallback((): Promise<EditorSession | null> => {
    return new Promise((resolve) => {
      passcodeResolverRef.current = resolve;
      setPasscodeModalOpen(true);
    });
  }, []);

  const getAdminCredential = useCallback(async (): Promise<AuthCredential | null> => {
    if (isAdminSession(editorSession) && editorSession) {
      return { token: editorSession.token, passcode: editorSession.passcode };
    }
    if (editorSession && !isAdminSession(editorSession)) {
      setStatusMsg({
        text: `Signed in as ${editorSession.editor} (Dosing access). Editing Quick Reorder links requires Admin access (Dave or Tim).`,
        isError: true,
      });
      return null;
    }
    const verified = await promptForPasscode();
    if (!verified) {
      return null;
    }
    onUnlockSession(verified);
    if (!isAdminSession(verified)) {
      setStatusMsg({
        text: `Signed in as ${verified.editor} (Dosing access). Editing Quick Reorder links requires Admin access (Dave or Tim).`,
        isError: true,
      });
      return null;
    }
    return { token: verified.token, passcode: verified.passcode };
  }, [editorSession, onUnlockSession, promptForPasscode]);

  const showConfirmModal = useCallback((message: string): Promise<boolean> => {
    return new Promise((resolve) => {
      confirmResolverRef.current = resolve;
      setConfirmModalState({ open: true, message });
    });
  }, []);

  const toggleEditMode = useCallback(async () => {
    setStatusMsg(null);
    if (isEditing) {
      exitEditMode();
      return;
    }

    const auth = await getAdminCredential();
    if (!auth) {
      return;
    }
    setIsEditing(true);
  }, [exitEditMode, getAdminCredential, isEditing]);

  const openAddForm = useCallback(() => {
    setStatusMsg(null);
    setEditingItemId(null);
    setCategoryInput('');
    setLabelInput('');
    setUrlInput('');
    setIsFormOpen(true);
    window.setTimeout(() => {
      firstInputRef.current?.focus();
    }, 20);
  }, []);

  const startEdit = useCallback((item: ReorderLinkItem) => {
    setStatusMsg(null);
    setEditingItemId(item.id);
    setCategoryInput(item.category || '');
    setLabelInput(item.label || '');
    setUrlInput(item.url || '');
    setIsFormOpen(true);
    window.setTimeout(() => {
      formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      firstInputRef.current?.focus();
    }, 20);
  }, []);

  const handleApiError = useCallback(
    (errorText: string) => {
      if (isForbiddenAdminError(errorText)) {
        exitEditMode();
      } else if (isAuthFailureError(errorText)) {
        onLockSession();
      }
      setStatusMsg({ text: errorText, isError: true });
    },
    [exitEditMode, onLockSession]
  );

  const handleFormSubmit = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (isSubmitting) return;

      const category = categoryInput.trim() || 'Supplies';
      const label = labelInput.trim();
      const rawUrl = urlInput.trim();

      if (!label) {
        setStatusMsg({ text: 'Product name is required.', isError: true });
        return;
      }

      const safeUrl = toSafeHttpUrl(rawUrl);
      if (!safeUrl) {
        setStatusMsg({ text: 'Please enter a valid https:// URL.', isError: true });
        return;
      }

      const auth = await getAdminCredential();
      if (!auth) return;

      const updating = editingItemId !== null;
      const nextList = updating
        ? items.map((existing) =>
            existing.id === editingItemId
              ? { ...existing, category, label, url: safeUrl }
              : existing
          )
        : [...items, { id: `link-${Date.now()}`, category, label, url: safeUrl }];

      if (isSandbox) {
        onLinksChange(nextList);
        resetForm();
        setStatusMsg({
          text: `${sandboxModeLabel}: updated in memory only — not saved to production.`,
          isError: false,
        });
        return;
      }

      setIsSubmitting(true);
      setStatusMsg({ text: updating ? 'Updating...' : 'Saving...', isError: false });

      const result = await saveReorderLinksAction(nextList, auth);

      setIsSubmitting(false);

      if (!result.ok) {
        handleApiError(result.error);
        return;
      }

      onLinksChange(result.links);
      resetForm();
      setStatusMsg({ text: updating ? 'Updated.' : 'Saved.', isError: false });
    },
    [
      categoryInput,
      editingItemId,
      getAdminCredential,
      handleApiError,
      isSandbox,
      isSubmitting,
      items,
      labelInput,
      onLinksChange,
      resetForm,
      sandboxModeLabel,
      urlInput,
    ]
  );

  const handleDelete = useCallback(
    async (item: ReorderLinkItem) => {
      const confirmed = await showConfirmModal(`Delete "${item.label}"?`);
      if (!confirmed) return;

      const auth = await getAdminCredential();
      if (!auth) return;

      const nextList = items.filter((existing) => existing.id !== item.id);

      if (isSandbox) {
        onLinksChange(nextList);
        if (editingItemId === item.id) {
          resetForm();
        }
        setStatusMsg({
          text: `${sandboxModeLabel}: deleted in memory only — not saved to production.`,
          isError: false,
        });
        return;
      }

      setStatusMsg({ text: 'Deleting...', isError: false });
      const result = await saveReorderLinksAction(nextList, auth);
      if (!result.ok) {
        handleApiError(result.error);
        return;
      }

      onLinksChange(result.links);
      if (editingItemId === item.id) {
        resetForm();
      }
      setStatusMsg({ text: 'Deleted.', isError: false });
    },
    [
      editingItemId,
      getAdminCredential,
      handleApiError,
      isSandbox,
      items,
      onLinksChange,
      resetForm,
      sandboxModeLabel,
      showConfirmModal,
    ]
  );

  const reorderItems = useCallback(
    async (sourceId: string, targetId: string, after: boolean) => {
      if (!sourceId || !targetId || sourceId === targetId) return;

      const previous = items.map((item) => ({ ...item }));
      const fromIndex = previous.findIndex((item) => item.id === sourceId);
      const targetIndexRaw = previous.findIndex((item) => item.id === targetId);
      if (fromIndex === -1 || targetIndexRaw === -1) return;

      const next = [...previous];
      const [moved] = next.splice(fromIndex, 1);
      const adjustedTargetIdx = next.findIndex((item) => item.id === targetId);
      if (adjustedTargetIdx === -1) return;

      const insertAt = after ? adjustedTargetIdx + 1 : adjustedTargetIdx;
      next.splice(insertAt, 0, moved);

      // Optimistic local reorder
      onLinksChange(next);

      if (isSandbox) {
        setStatusMsg({
          text: `${sandboxModeLabel}: reordered in memory only — not saved to production.`,
          isError: false,
        });
        return;
      }

      const auth = await getAdminCredential();
      if (!auth) {
        onLinksChange(previous);
        return;
      }

      setStatusMsg({ text: 'Saving order...', isError: false });
      const result = await saveReorderLinksAction(next, auth);

      if (!result.ok) {
        onLinksChange(previous);
        handleApiError(result.error);
        return;
      }

      onLinksChange(result.links);
      setStatusMsg({ text: 'Order saved.', isError: false });
    },
    [getAdminCredential, handleApiError, isSandbox, items, onLinksChange, sandboxModeLabel]
  );

  const groupedItems = useMemo(() => {
    const groups: { category: string; items: { item: ReorderLinkItem; globalIndex: number }[] }[] =
      [];
    const groupMap = new Map<string, { item: ReorderLinkItem; globalIndex: number }[]>();

    items.forEach((item, globalIndex) => {
      const cat = item.category || 'Supplies';
      let bucket = groupMap.get(cat);
      if (!bucket) {
        bucket = [];
        groupMap.set(cat, bucket);
        groups.push({ category: cat, items: bucket });
      }
      bucket.push({ item, globalIndex });
    });

    return groups;
  }, [items]);

  const handlePasscodeSuccess = useCallback((session: EditorSession) => {
    setPasscodeModalOpen(false);
    passcodeResolverRef.current?.(session);
    passcodeResolverRef.current = null;
  }, []);

  const handlePasscodeCancel = useCallback(() => {
    setPasscodeModalOpen(false);
    passcodeResolverRef.current?.(null);
    passcodeResolverRef.current = null;
  }, []);

  const handleConfirmYes = useCallback(() => {
    setConfirmModalState({ open: false, message: '' });
    confirmResolverRef.current?.(true);
    confirmResolverRef.current = null;
  }, []);

  const handleConfirmNo = useCallback(() => {
    setConfirmModalState({ open: false, message: '' });
    confirmResolverRef.current?.(false);
    confirmResolverRef.current = null;
  }, []);

  return (
    <div className="cw-card">
      <div className="cw-card-header-row">
        <div>
          <h1>Reorder Consumables</h1>
          <p>
            Direct links for restocking your 13,440-gallon Las Vegas pool chemicals and WaterGuru
            C5+ cassettes.
          </p>
        </div>
        <div className="cw-header-actions">
          {hasAdminAccess && (
            <button
              type="button"
              className="cw-btn-primary cw-edit-only"
              onClick={openAddForm}
            >
              + Add New
            </button>
          )}
          {canShowEditButton && (
            <button
              type="button"
              id="toggle-edit-reorder-btn"
              className="cw-refresh-btn"
              onClick={toggleEditMode}
            >
              {isEditing ? 'Done Editing' : 'Edit Links'}
            </button>
          )}
        </div>
      </div>

      {statusMsg && (
        <div
          role="status"
          className={`cw-status-banner${statusMsg.isError ? ' error' : ''}`}
        >
          {statusMsg.text}
        </div>
      )}

      {isFormOpen && (
        <div ref={formCardRef} className="cw-edit-form-card">
          <h2>{editingItemId ? 'Edit Link' : 'Add Link'}</h2>
          <form onSubmit={handleFormSubmit}>
            <div className="cw-edit-grid">
              <div className="cw-edit-field">
                <label htmlFor="cw-reorder-category">Category</label>
                <input
                  ref={firstInputRef}
                  id="cw-reorder-category"
                  type="text"
                  className="cw-edit-input"
                  value={categoryInput}
                  onChange={(e) => setCategoryInput(e.target.value)}
                  placeholder="e.g. WaterGuru Cassettes"
                  disabled={isSubmitting}
                />
              </div>
              <div className="cw-edit-field">
                <label htmlFor="cw-reorder-label">Product Name</label>
                <input
                  id="cw-reorder-label"
                  type="text"
                  className="cw-edit-input"
                  value={labelInput}
                  onChange={(e) => setLabelInput(e.target.value)}
                  placeholder="Product label"
                  disabled={isSubmitting}
                  required
                />
              </div>
              <div className="cw-edit-field">
                <label htmlFor="cw-reorder-url">Link URL</label>
                <input
                  id="cw-reorder-url"
                  type="url"
                  className="cw-edit-input"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://..."
                  disabled={isSubmitting}
                  required
                />
              </div>
            </div>
            <div className="cw-edit-form-actions">
              <button
                type="button"
                className="cw-refresh-btn"
                disabled={isSubmitting}
                onClick={resetForm}
              >
                Cancel
              </button>
              <button type="submit" className="cw-btn-primary" disabled={isSubmitting}>
                {isSubmitting
                  ? editingItemId
                    ? 'Updating...'
                    : 'Saving...'
                  : editingItemId
                    ? 'Update Link'
                    : 'Save Link'}
              </button>
            </div>
          </form>
        </div>
      )}

      <div id="cw-reorder-container">
        {links !== null && items.length === 0 ? (
          <p>No reorder links configured.</p>
        ) : (
          groupedItems.map((group) => (
            <div key={group.category} className="cw-reorder-group">
              <div className="cw-reorder-cat">{group.category}</div>
              {group.items.map(({ item, globalIndex }) => {
                const safeUrl = toSafeHttpUrl(item.url);
                const isDragging = draggedId === item.id;
                const isDropBefore =
                  dropTarget?.id === item.id && !dropTarget.after && draggedId !== item.id;
                const isDropAfter =
                  dropTarget?.id === item.id && dropTarget.after && draggedId !== item.id;

                return (
                  <div
                    key={item.id}
                    data-id={item.id}
                    draggable={isEditing}
                    className={`cw-reorder-item${isDragging ? ' cw-dragging' : ''}${
                      isDropBefore ? ' cw-drag-over-before' : ''
                    }${isDropAfter ? ' cw-drag-over-after' : ''}`}
                    onDragStart={(e) => {
                      if (!isEditing) return;
                      setDraggedId(item.id);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', item.id);
                    }}
                    onDragOver={(e) => {
                      if (!isEditing || !draggedId || draggedId === item.id) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      const rect = e.currentTarget.getBoundingClientRect();
                      const after = e.clientY - rect.top > rect.height / 2;
                      setDropTarget({ id: item.id, after });
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                        setDropTarget((prev) => (prev?.id === item.id ? null : prev));
                      }
                    }}
                    onDrop={(e) => {
                      if (!isEditing) return;
                      e.preventDefault();
                      const sourceId = draggedId || e.dataTransfer.getData('text/plain');
                      const rect = e.currentTarget.getBoundingClientRect();
                      const after = e.clientY - rect.top > rect.height / 2;
                      setDraggedId(null);
                      setDropTarget(null);
                      if (sourceId && sourceId !== item.id) {
                        reorderItems(sourceId, item.id, after);
                      }
                    }}
                    onDragEnd={() => {
                      setDraggedId(null);
                      setDropTarget(null);
                    }}
                  >
                    <div className="cw-reorder-main">
                      <span className="cw-reorder-label">{item.label}</span>
                      {safeUrl && <span className="cw-reorder-print-url">{safeUrl}</span>}
                    </div>
                    <div className="cw-reorder-actions">
                      {hasAdminAccess && isEditing && (
                        <>
                          <button
                            type="button"
                            className="cw-refresh-btn cw-edit-only"
                            aria-label={`Move ${item.label} up`}
                            disabled={globalIndex === 0}
                            onClick={() => {
                              if (globalIndex > 0) {
                                reorderItems(item.id, items[globalIndex - 1].id, false);
                              }
                            }}
                          >
                            &uarr;
                          </button>
                          <button
                            type="button"
                            className="cw-refresh-btn cw-edit-only"
                            aria-label={`Move ${item.label} down`}
                            disabled={globalIndex === items.length - 1}
                            onClick={() => {
                              if (globalIndex < items.length - 1) {
                                reorderItems(item.id, items[globalIndex + 1].id, true);
                              }
                            }}
                          >
                            &darr;
                          </button>
                          <button
                            type="button"
                            className="cw-refresh-btn cw-edit-only"
                            onClick={() => startEdit(item)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="cw-btn-danger cw-edit-only"
                            onClick={() => handleDelete(item)}
                          >
                            Delete
                          </button>
                        </>
                      )}
                      {safeUrl && (
                        <a
                          className="cw-btn-primary"
                          href={safeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Order / View &#8599;
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ))
        )}
      </div>

      <PasscodeModal
        open={passcodeModalOpen}
        title="Admin Access Required"
        description="Select an Admin account (Dave or Tim) to sign in or set your password on first visit."
        adminOnly
        onVerify={verifyPasscodeAction}
        onSuccess={handlePasscodeSuccess}
        onCancel={handlePasscodeCancel}
      />

      <ConfirmModal
        open={confirmModalState.open}
        message={confirmModalState.message}
        onConfirm={handleConfirmYes}
        onCancel={handleConfirmNo}
      />
    </div>
  );
}
