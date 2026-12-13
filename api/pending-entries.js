import { sql } from '../lib/db.js';
import { checkAuth } from '../lib/auth.js';
import { handlePreflight } from '../lib/cors.js';
import { formatEntry, formatDate } from '../lib/format.js';
import { logActivity } from '../lib/activity.js';

// GET /api/pending-entries?action=pending
//   Public, unauthenticated pending-count check for the SHBN Control
//   Tower dashboard (a static page with no login/API key - it only
//   needs a number, never entry detail). Folded into this file rather
//   than its own endpoint because Vercel's Hobby plan caps a deployment
//   at 12 serverless functions and this project is already at that
//   limit - this mirrors how the Departmental Invoice Record app
//   exposes its own pending count via /api/invoices?action=pending.
//
// GET /api/pending-entries  (no action param)
//   Index.html does `pendingEntries = data;` directly on the result of
//   this call and treats it as an array (.length, .slice, .find) - so
//   this path returns a bare JSON array, not {status, pendingEntries}.
//   Requires the API key like the rest of the authenticated API.
export default async function handler(req, res) {
  if (handlePreflight(req, res)) return;

  const action = (req.query && req.query.action) || '';

  if (action === 'pending') {
    try {
      const rows = await sql`
        SELECT COUNT(*)::int AS count FROM log_entries WHERE material_number IS NULL
      `;
      res.status(200).json({ status: 'success', pendingCount: rows[0].count });
    } catch (err) {
      console.error(err);
      res.status(500).json({ status: 'error', message: err.message });
    }
    return;
  }

  if (!checkAuth(req, res)) return;

  // POST /api/pending-entries { action: 'mark-sap-pushed', ids: [..] }
  //   Called by the SAP push bookmarklet after it has added entries to SAP. Bumps each entry's
  //   push count and stamps the time, so the next person is warned before pushing it again.
  //   (Folded in here, not a new file: the project is at Vercel Hobby's 12-function limit.)
  if (req.method === 'POST') {
    try {
      const body = req.body || {};
      // entries: [{ id, qty, uom }] where qty/uom = the quantity converted to SAP's unit (Sloc 2000).
      const list = Array.isArray(body.entries) ? body.entries : (Array.isArray(body.ids) ? body.ids.map((id) => ({ id })) : []);
      const items = list
        .map((x) => ({ id: Number(x.id), qty: x.qty == null || x.qty === '' ? null : Number(x.qty), uom: x.uom ? String(x.uom) : null }))
        .filter((x) => Number.isInteger(x.id));
      if (body.action !== 'mark-sap-pushed' || items.length === 0) {
        res.status(400).json({ status: 'error', message: 'Expected { action: "mark-sap-pushed", entries: [{id, qty, uom}] }' });
        return;
      }
      const updated = await sql`
        UPDATE log_entries AS l
        SET sap_push_count = COALESCE(l.sap_push_count, 0) + 1,
            sap_last_pushed_at = NOW(),
            sap_qty = u.qty,
            sap_uom = u.uom
        FROM unnest(${items.map((x) => x.id)}::int[], ${items.map((x) => x.qty)}::numeric[], ${items.map((x) => x.uom)}::text[]) AS u(id, qty, uom)
        WHERE l.id = u.id
        RETURNING l.id, l.material, l.quantity, l.uom, l.sap_push_count, l.sap_last_pushed_at, l.sap_qty, l.sap_uom
      `;
      await logActivity(
        'sap_push',
        `Pushed ${updated.length} entr${updated.length === 1 ? 'y' : 'ies'} to SAP (Sloc 2000)`,
        updated.map((r) => `${r.material}: ${r.quantity} ${r.uom || ''}${r.sap_qty != null ? ' -> ' + Number(r.sap_qty) + ' ' + (r.sap_uom || '') : ''}${r.sap_push_count > 1 ? ' (pushed ' + r.sap_push_count + 'x)' : ''}`),
        null
      );
      res.status(200).json({
        status: 'success',
        entries: updated.map((r) => ({
          id: r.id,
          sapPushCount: r.sap_push_count,
          sapLastPushedAt: formatDate(r.sap_last_pushed_at),
          sapQty: r.sap_qty == null ? null : Number(r.sap_qty),
          sapUom: r.sap_uom,
        })),
      });
    } catch (err) {
      console.error(err);
      res.status(500).json({ status: 'error', message: err.message });
    }
    return;
  }

  // GET /api/pending-entries?action=activity&limit=10&offset=0  -> Own Use Record Log, newest first.
  if (action === 'activity') {
    try {
      const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 50);
      const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
      const rows = await sql`
        SELECT id, created_at, type, summary, detail, actor FROM activity_log
        ORDER BY created_at DESC, id DESC
        LIMIT ${limit + 1} OFFSET ${offset}
      `;
      res.status(200).json({
        status: 'success',
        hasMore: rows.length > limit,
        activities: rows.slice(0, limit).map((r) => ({
          id: r.id, date: formatDate(r.created_at), type: r.type, summary: r.summary, detail: r.detail, actor: r.actor,
        })),
      });
    } catch (err) {
      console.error(err);
      res.status(500).json({ status: 'error', message: err.message });
    }
    return;
  }

  try {
    const rows = await sql`
      SELECT * FROM log_entries WHERE material_number IS NULL ORDER BY created_at ASC
    `;
    const entries = rows.map((r) => ({
      ...formatEntry(r),
      sapPushCount: r.sap_push_count || 0,
      sapLastPushedAt: r.sap_last_pushed_at ? formatDate(r.sap_last_pushed_at) : null,
      sapQty: r.sap_qty == null ? null : Number(r.sap_qty),
      sapUom: r.sap_uom || null,
    }));

    // Attach each material's unit -> numerator map ({ EA: 1, PAC: 10, CAR: 100 }) for the
    // SAP push bookmarklet. Not shown anywhere in the app. If the numerator column does not
    // exist yet (migration not run) the list still loads, just without it.
    try {
      const mats = [...new Set(rows.map((r) => r.material).filter(Boolean))];
      const map = {};
      if (mats.length > 0) {
        const nums = await sql`
          SELECT material, uom, numerator FROM master_list
          WHERE material = ANY(${mats}) AND numerator IS NOT NULL
        `;
        for (const n of nums) {
          const u = String(n.uom || '').trim().toUpperCase();
          if (!u) continue;
          map[n.material] = map[n.material] || {};
          if (!(u in map[n.material])) map[n.material][u] = n.numerator;
        }
      }
      entries.forEach((e) => { e.numerators = map[e.material] || {}; });
    } catch (numErr) {
      console.error('numerator lookup failed', numErr);
      entries.forEach((e) => { e.numerators = {}; });
    }

    res.status(200).json(entries);
  } catch (err) {
    console.error(err);
    res.status(500).json({ status: 'error', message: err.message });
  }
}
