import { checkAccess, getCrm, handleError, jsonResponse, readBody, withIdempotency } from '@/lib/crm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req) {
  try {
    checkAccess(req);
    const { raw, p } = await readBody(req, 200000);
    const { db, leads } = await getCrm();
    const resStr = await withIdempotency(req, 'agency/leads/import', raw, db, () => leads.importBatch(p.leads));
    return jsonResponse(resStr);
  } catch (e) {
    return handleError(e);
  }
}
