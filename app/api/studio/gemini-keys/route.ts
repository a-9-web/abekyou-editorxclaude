import { NextRequest, NextResponse } from 'next/server';
import { listGeminiKeys, addGeminiKey, deleteGeminiKey, updateGeminiKey } from '@/lib/studio/gemini-key-vault';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'no-store, private' };

function local(request: NextRequest): boolean {
  return ['localhost', '127.0.0.1', '::1'].includes(request.nextUrl.hostname.toLowerCase()) &&
    !['cross-site', 'same-site'].includes(request.headers.get('sec-fetch-site') ?? '');
}
function errorResponse(error: unknown, status = 400) {
  const message = error instanceof Error ? error.message : 'Key vault request failed.';
  return NextResponse.json({ error: message }, { status, headers });
}
export async function GET(request: NextRequest) {
  if (!local(request)) return errorResponse(new Error('Gemini vault is available on localhost only.'), 403);
  try {
    return NextResponse.json({ keys: await listGeminiKeys() }, { headers });
  } catch {
    return errorResponse(new Error('Unable to read the local Gemini key vault.'), 500);
  }
}
export async function POST(request: NextRequest) {
  if (!local(request)) return errorResponse(new Error('Gemini vault is available on localhost only.'), 403);
  if (Number(request.headers.get('content-length') || 0) > 3000)
    return errorResponse(new Error('Request is too large.'), 413);
  let body: unknown;
  try { body = await request.json(); }
  catch { return errorResponse(new Error('Invalid JSON.')); }
  if (!body || typeof body !== 'object' || Array.isArray(body))
    return errorResponse(new Error('Expected key and account label.'));
  const input = body as Record<string, unknown>;
  if (typeof input.key !== 'string' || typeof input.label !== 'string' ||
      (input.projectId !== undefined && typeof input.projectId !== 'string'))
    return errorResponse(new Error('Expected key and account label.'));
  try {
    const key = await addGeminiKey(input.key, input.label, input.projectId as string | undefined);
    return NextResponse.json({ key }, { status: 201, headers });
  } catch (error) {
    return errorResponse(error);
  }
}
export async function PATCH(request: NextRequest) {
  if (!local(request)) return errorResponse(new Error('Gemini vault is available on localhost only.'), 403);
  let body: unknown;
  try { body = await request.json(); }
  catch { return errorResponse(new Error('Invalid JSON.')); }
  if (!body || typeof body !== 'object' || Array.isArray(body))
    return errorResponse(new Error('Expected key identifier and action.'));
  const input = body as Record<string, unknown>;
  const id = input.id;
  const action = input.action;
  if (typeof id !== 'string' ||
      !['activate', 'disable', 'set-project', 'rename'].includes(String(action)) ||
      (input.projectId !== undefined && typeof input.projectId !== 'string') ||
      (input.label !== undefined && typeof input.label !== 'string'))
    return errorResponse(new Error('Invalid key update.'));
  try {
    const key = await updateGeminiKey(
      id,
      action as 'activate' | 'disable' | 'set-project' | 'rename',
      (action === 'rename' ? input.label : input.projectId) as string | undefined,
    );
    return key ? NextResponse.json({ key }, { headers }) : errorResponse(new Error('Key not found.'), 404);
  } catch (error) {
    return errorResponse(error);
  }
}
export async function DELETE(request: NextRequest) {
  if (!local(request)) return errorResponse(new Error('Gemini vault is available on localhost only.'), 403);
  let body: unknown;
  try { body = await request.json(); }
  catch { return errorResponse(new Error('Invalid JSON.')); }
  const id = body && typeof body === 'object' && !Array.isArray(body)
    ? (body as Record<string, unknown>).id : undefined;
  if (typeof id !== 'string') return errorResponse(new Error('Key ID is required.'));
  try {
    const deleted = await deleteGeminiKey(id);
    return deleted ? NextResponse.json({ deleted: true }, { headers }) : errorResponse(new Error('Key not found.'), 404);
  } catch (error) {
    return errorResponse(error);
  }
}
