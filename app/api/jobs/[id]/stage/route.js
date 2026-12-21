import { checkAccess, fail, getCrm, handleError, jsonResponse, readBody, withIdempotency } from '@/lib/crm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req, context) {
  try {
    checkAccess(req);
    const { id } = await context.params;
    if (!/^\d+$/.test(id)) fail('Invalid id', 400);
    const { raw, p } = await readBody(req);
    const { db, setJobStage } = await getCrm();
    const resStr = await withIdempotency(req, `jobs/${id}/stage`, raw, db, () => setJobStage(Number(id), p));
    return jsonResponse(resStr);
  } catch (e) {
    return handleError(e);
  }
}
