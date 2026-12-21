import { checkAccess, handleError } from '@/lib/crm';
import { handleGmailAction } from '@/lib/gmail-web';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req, context) {
  try {
    checkAccess(req);
    const { action } = await context.params;
    return await handleGmailAction(req, action);
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req, context) {
  try {
    checkAccess(req);
    const { action } = await context.params;
    return await handleGmailAction(req, action);
  } catch (e) {
    return handleError(e);
  }
}
