import { checkAccess, fail, getCrm, handleError, jsonResponse, readBody } from '@/lib/crm';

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
    const { db } = await getCrm();
    const job = await db.get('SELECT * FROM jobs WHERE id=?', [parseId(id)]);
    if (!job) fail('Unknown job', 404);
    return jsonResponse(job);
  } catch (e) {
    return handleError(e);
  }
}

export async function PATCH(req, context) {
  try {
    checkAccess(req);
    const { id } = await context.params;
    const { p } = await readBody(req);
    const { db, updateJob } = await getCrm();
    const result = await db.tx(() => updateJob(parseId(id), p));
    return jsonResponse(result);
  } catch (e) {
    return handleError(e);
  }
}

export async function DELETE(req, context) {
  try {
    checkAccess(req);
    const { id } = await context.params;
    const { db, deleteJob } = await getCrm();
    const result = await db.tx(() => deleteJob(parseId(id)));
    return jsonResponse(result);
  } catch (e) {
    return handleError(e);
  }
}
