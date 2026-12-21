import { checkAccess, fail, getCrm, handleError, jsonResponse } from '@/lib/crm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function parseId(raw) {
  if (!/^\d+$/.test(raw)) fail('Invalid id', 400);
  return Number(raw);
}

export async function GET(req, context) {
  try {
    checkAccess(req);
    const { id } = await context.params;
    const { leads } = await getCrm();
    return jsonResponse(await leads.read('agency/leads/' + parseId(id)));
  } catch (e) {
    return handleError(e);
  }
}

export async function DELETE(req, context) {
  try {
    checkAccess(req);
    const { id } = await context.params;
    const { db, leads } = await getCrm();
    const result = await db.tx(() => leads.remove(parseId(id)));
    return jsonResponse(result);
  } catch (e) {
    return handleError(e);
  }
}
