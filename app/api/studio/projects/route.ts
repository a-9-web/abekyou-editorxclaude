import { NextRequest, NextResponse } from 'next/server';
import { createProject, listProjects, ProjectStorageError } from '@/lib/studio/project-fs';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const isLocal=(request:NextRequest)=>['localhost','127.0.0.1','::1'].includes(request.nextUrl.hostname.toLowerCase());
const fail=(err:unknown)=>err instanceof ProjectStorageError
  ? NextResponse.json({error:err.message},{status:err.status})
  : NextResponse.json({error:'Project storage is temporarily unavailable.'},{status:500});

/** GET /api/studio/projects — disk-scanned projects, newest first. */
export async function GET(request:NextRequest) {
  if (!isLocal(request)) return NextResponse.json({error:'Project manager is localhost-only.'},{status:403});
  try { return NextResponse.json({projects:await listProjects()},{headers:{'Cache-Control':'no-store'}}); }
  catch(err) { return fail(err); }
}

/** POST /api/studio/projects — create empty or migrated legacy Studio project. */
export async function POST(request:NextRequest) {
  if (!isLocal(request)) return NextResponse.json({error:'Project manager is localhost-only.'},{status:403});
  let value:unknown;
  try {
    if (Number(request.headers.get('content-length')||0) > 5*1024*1024)
      return NextResponse.json({error:'Project state too large.'},{status:413});
    value=await request.json();
  } catch { return NextResponse.json({error:'Invalid project JSON.'},{status:400}); }
  if (!value || typeof value!=='object' || Array.isArray(value))
    return NextResponse.json({error:'Provide a project title.'},{status:400});
  const body=value as Record<string,unknown>;
  if (typeof body.title!=='string' || body.title.trim().length===0 || body.title.length>150)
    return NextResponse.json({error:'Project title must contain 1–150 characters.'},{status:400});
  try {
    const project=await createProject(body.title,body.initialState);
    return NextResponse.json({project},{status:201,headers:{'Cache-Control':'no-store'}});
  } catch(err) { return fail(err); }
}
