/**
 * coediting.ts - Real-time co-editing business logic for the Reteia panel.
 *
 * Builds on top of the existing collision lock system to share cursor positions
 * and field-level edits between concurrent draft editors. All persistence is
 * handled by src/db.ts; this module owns the public API and event broadcasting.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import {
  upsertCursorPosition,
  listCursorPositions as dbListCursorPositions,
  upsertFieldEdit,
  getLatestFieldEdits as dbGetLatestFieldEdits,
  getLatestFieldEditByName,
  emitCollisionLockEvent,
  type DraftCursorPosition,
  type DraftFieldEdit,
  type CursorMovedEvent,
  type FieldEditedEvent,
} from './db';

/**
 * Normalized cursor range shape returned to clients.
 */
export interface CursorRange {
  start?: number;
  end?: number;
  field?: string;
}

/**
 * Cursor position enriched with a parsed cursor range.
 */
export interface CoeditingCursor {
  id: number;
  draftId: number;
  userId: number;
  username: string;
  cursorRange: CursorRange;
  updatedAt: string;
}

/**
 * Field edit enriched for API responses.
 */
export interface CoeditingFieldEdit {
  id: number;
  draftId: number;
  userId: number;
  username: string;
  fieldName: string;
  value: string;
  appliedAt: string;
}

/**
 * Parses a JSON cursor range safely, falling back to an empty object.
 *
 * @param raw - JSON string stored in the database.
 * @returns Parsed cursor range.
 */
function parseCursorRange(raw: string | null | undefined): CursorRange {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return {
        start: typeof parsed.start === 'number' ? parsed.start : undefined,
        end: typeof parsed.end === 'number' ? parsed.end : undefined,
        field: typeof parsed.field === 'string' ? parsed.field : undefined,
      };
    }
  } catch {
    // ignore malformed JSON
  }
  return {};
}

/**
 * Converts a raw DB cursor row to the public CoeditingCursor shape.
 *
 * @param row - Database cursor position row.
 * @returns Normalized cursor position.
 */
function toCoeditingCursor(row: DraftCursorPosition): CoeditingCursor {
  return {
    id: row.id,
    draftId: row.draft_id,
    userId: row.user_id,
    username: row.username,
    cursorRange: parseCursorRange(row.cursor_range),
    updatedAt: row.updated_at,
  };
}

/**
 * Converts a raw DB field edit row to the public CoeditingFieldEdit shape.
 *
 * @param row - Database field edit row.
 * @returns Normalized field edit.
 */
function toCoeditingFieldEdit(row: DraftFieldEdit): CoeditingFieldEdit {
  return {
    id: row.id,
    draftId: row.draft_id,
    userId: row.user_id,
    username: row.username,
    fieldName: row.field_name,
    value: row.value,
    appliedAt: row.applied_at,
  };
}

/**
 * Updates the cursor position for a user on a draft and broadcasts the change.
 *
 * @param draftId - Draft identifier.
 * @param userId - User identifier.
 * @param username - Username for display.
 * @param cursorRange - Cursor range (start, end, optional field).
 * @returns The persisted cursor position.
 */
export function updateCursorPosition(
  draftId: number,
  userId: number,
  username: string,
  cursorRange: CursorRange
): CoeditingCursor {
  const normalizedRange: CursorRange = {
    start: typeof cursorRange?.start === 'number' ? cursorRange.start : undefined,
    end: typeof cursorRange?.end === 'number' ? cursorRange.end : undefined,
    field: typeof cursorRange?.field === 'string' ? cursorRange.field : undefined,
  };
  const row = upsertCursorPosition(draftId, userId, username, normalizedRange);
  const position = toCoeditingCursor(row);
  broadcastCoeditingEvent({
    type: 'cursor-moved',
    resourceType: 'draft',
    resourceId: String(draftId),
    userId,
    username,
    draftId,
    cursorRange: position.cursorRange,
  });
  return position;
}

/**
 * Lists active cursor positions for a draft.
 *
 * @param draftId - Draft identifier.
 * @returns Array of cursor positions.
 */
export function listCursorPositions(draftId: number): CoeditingCursor[] {
  return dbListCursorPositions(draftId).map(toCoeditingCursor);
}

/**
 * Saves a field-level edit and broadcasts the change to other editors.
 *
 * @param draftId - Draft identifier.
 * @param userId - User identifier.
 * @param username - Username for attribution.
 * @param fieldName - Field being edited.
 * @param value - Current field value.
 * @returns The persisted field edit.
 */
export function saveFieldEdit(
  draftId: number,
  userId: number,
  username: string,
  fieldName: string,
  value: string
): CoeditingFieldEdit {
  const row = upsertFieldEdit(draftId, userId, username, fieldName, value);
  const edit = toCoeditingFieldEdit(row);
  broadcastCoeditingEvent({
    type: 'field-edited',
    resourceType: 'draft',
    resourceId: String(draftId),
    userId,
    username,
    draftId,
    fieldName: edit.fieldName,
    value: edit.value,
  });
  return edit;
}

/**
 * Returns the latest field edits for a draft.
 *
 * @param draftId - Draft identifier.
 * @returns Array of latest field edits.
 */
export function getLatestFieldEdits(draftId: number): CoeditingFieldEdit[] {
  return dbGetLatestFieldEdits(draftId).map(toCoeditingFieldEdit);
}

/**
 * Returns the latest edit for a specific draft field.
 *
 * @param draftId - Draft identifier.
 * @param fieldName - Field name.
 * @returns The latest field edit, or undefined.
 */
export function getLatestFieldEdit(
  draftId: number,
  fieldName: string
): CoeditingFieldEdit | undefined {
  const row = getLatestFieldEditByName(draftId, fieldName);
  return row ? toCoeditingFieldEdit(row) : undefined;
}

/**
 * Broadcasts a co-editing event through the shared collision lock event channel.
 *
 * Reusing the same EventEmitter allows the existing /admin/api/collision/stream
 * endpoint to forward cursor-moved and field-edited events alongside lock events.
 *
 * @param event - Co-editing event to broadcast.
 */
export function broadcastCoeditingEvent(event: CursorMovedEvent | FieldEditedEvent): void {
  emitCollisionLockEvent(event);
}
