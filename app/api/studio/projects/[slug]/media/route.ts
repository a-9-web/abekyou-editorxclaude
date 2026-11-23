import { NextRequest, NextResponse } from 'next/server';
import { isLocalStudioRequest } from '@/lib/studio/local-access';
import { adoptMedia, ProjectStorageError, readProject } from '@/lib/studio/project-fs';

export const runtime='nodejs';
export const dynamic='force-dynamic';
type Context={params:Promise<{slug:string}>};
export async function POST(request:NextRequest,{params}:Context) {
  if (!isLocalStudioRequest(request))
    return NextResponse.json({error:'Localhost only.'},{status:403});
  const slug=(await params).slug;
  let value:unknown;
  try {value=await request.json();}
  catch {return NextResponse.json({error:'Invalid JSON.'},{status:400});}
  if (!value || typeof value!=='object' || Array.isArray(value)) return NextResponse.json({error:'Expected a local media URL.'},{status:400});
  const body=value as Record<string,unknown>;
  if (typeof body.url!=='string') return NextResponse.json({error:'Media URL required.'},{status:400});
  const kind=['assets','audio','exports'].includes(String(body.kind)) ? body.kind as 'assets'|'audio'|'exports' : undefined;
  try {
    await readProject(slug);
    const filename=typeof body.filename==='string'?body.filename:undefined;
    const media=await adoptMedia(slug,body.url,kind,filename);
    return NextResponse.json(media,{headers:{'Cache-Control':'no-store'}});
  } catch(err) {
    return err instanceof ProjectStorageError
      ? NextResponse.json({error:err.message},{status:err.status})
      : NextResponse.json({error:'Could not move project media.'},{status:500});
  }
}
