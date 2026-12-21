import { checkAccess, getCrm, handleError, jsonResponse, readBody, withIdempotency } from '@/lib/crm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req) {
  try {
    checkAccess(req);
    const { raw, p } = await readBody(req);
    const { db, write } = await getCrm();
    const resStr = await withIdempotency(req, 'saved', raw, db, () => write('saved', p));
    return jsonResponse(resStr);
  } catch (e) {
    return handleError(e);
  }
}
