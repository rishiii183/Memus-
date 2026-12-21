import { checkAccess, fail, getCrm, handleError, jsonResponse } from '@/lib/crm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req, context) {
  try {
    checkAccess(req);
    const { id } = await context.params;
    if (!/^\d+$/.test(id)) fail('Invalid id', 400);
    const { db } = await getCrm();
    const events = await db.all('SELECT day,detail FROM events WHERE job=? ORDER BY id DESC', [Number(id)]);
    return jsonResponse(events);
  } catch (e) {
    return handleError(e);
  }
}
