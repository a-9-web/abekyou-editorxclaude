import { NextRequest, NextResponse } from 'next/server';
import {
  getVoiceoverHistoryEntry,
  listVoiceoverHistory,
} from '@/lib/studio/voiceover-history';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function isLocalhost(request: NextRequest): boolean {
  return ['localhost', '127.0.0.1', '::1'].includes(request.nextUrl.hostname.toLowerCase());
}

export async function GET(request: NextRequest) {
  if (!isLocalhost(request)) {
    return NextResponse.json({ error: 'Voiceover history is available on localhost only.' }, { status: 403 });
  }

  try {
    const id = request.nextUrl.searchParams.get('id');
    if (id) {
      const record = await getVoiceoverHistoryEntry(id);
      if (!record) {
        return NextResponse.json({ error: 'The requested voiceover generation was not found.' }, { status: 404 });
      }
      return NextResponse.json({ record });
    }

    return NextResponse.json({ records: await listVoiceoverHistory() });
  } catch (error) {
    console.error('[voiceover/history] Could not read history:', error);
    return NextResponse.json({
      error: 'Abekyo could not read voiceover history. Check the private Studio storage directory.',
      code: 'VOICEOVER_HISTORY_READ_FAILED',
    }, { status: 500 });
  }
}
