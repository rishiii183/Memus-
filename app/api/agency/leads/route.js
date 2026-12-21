import { checkAccess, getCrm, handleError, jsonResponse, readBody, withIdempotency } from '@/lib/crm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req) {
  try {
    checkAccess(req);
    const { leads } = await getCrm();
    return jsonResponse(await leads.read('agency/leads'));
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req) {
  try {
    checkAccess(req);
    const { raw, p } = await readBody(req);
    const { db, leads } = await getCrm();
    const resStr = await withIdempotency(req, 'agency/leads', raw, db, () => leads.write('agency/leads', p));
    return jsonResponse(resStr);
  } catch (e) {
    return handleError(e);
  }
}
