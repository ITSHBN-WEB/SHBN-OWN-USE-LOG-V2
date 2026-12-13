import { sql } from './db.js';

// Writes one row to the Own Use Record Log (activity_log). Logging must NEVER break the action
// being logged, so any failure (e.g. the table has not been created yet) is swallowed.
export async function logActivity(type, summary, detailLines, actor) {
  try {
    const lines = Array.isArray(detailLines) ? detailLines : [];
    const shown = lines.slice(0, 6);
    if (lines.length > shown.length) shown.push(`...and ${lines.length - shown.length} more`);
    await sql`
      INSERT INTO activity_log (type, summary, detail, actor)
      VALUES (${type}, ${summary}, ${shown.join('\n') || null}, ${actor || null})
    `;
  } catch (err) {
    console.error('activity log failed', err.message);
  }
}
