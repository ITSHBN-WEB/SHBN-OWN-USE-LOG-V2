import { sql } from '../lib/db.js';
import { checkAuth } from '../lib/auth.js';
import { handlePreflight } from '../lib/cors.js';
import { logActivity } from '../lib/activity.js';

// POST /api/masterlist-update { id, material, description, uom, ean, numerator? }
// numerator: when the key is sent, '' clears it, a whole number > 0 sets it. When the key is
// absent the stored numerator is left untouched.
export default async function handler(req, res) {
  if (handlePreflight(req, res)) return;
  if (!checkAuth(req, res)) return;
  if (req.method !== 'POST') {
    res.status(405).json({ status: 'error', message: 'Method not allowed' });
    return;
  }

  try {
    const { id, material, description, uom, ean } = req.body;
    const hasNumerator = Object.prototype.hasOwnProperty.call(req.body, 'numerator');
    const rawNum = req.body.numerator == null ? '' : String(req.body.numerator).trim();
    const numerator = rawNum === '' ? null : Number(rawNum);
    if (hasNumerator && numerator !== null && (!Number.isInteger(numerator) || numerator < 1)) {
      res.status(400).json({ status: 'error', message: 'Numerator must be a whole number of 1 or more.' });
      return;
    }
    if (!id || !material || !ean) {
      res.status(400).json({ status: 'error', message: 'Missing id, material, or EAN/UPC.' });
      return;
    }

    const result = await sql`
      UPDATE master_list
      SET material = ${material}, description = ${description || ''}, uom = ${uom || ''}, ean = ${ean},
          numerator = CASE WHEN ${hasNumerator} THEN ${numerator}::int ELSE numerator END
      WHERE id = ${id}
      RETURNING id
    `;

    if (result.length === 0) {
      res.status(404).json({ status: 'error', message: 'Item not found.' });
      return;
    }

    await logActivity('masterlist', 'Masterlist: item edited', [`${material} - ${description || ''}`, `UOM ${uom || '-'} | numerator ${hasNumerator ? (numerator == null ? 'cleared' : numerator) : 'unchanged'} | EAN ${ean}`]);

    res.status(200).json({ status: 'success' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ status: 'error', message: err.message });
  }
}
