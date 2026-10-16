import { NextRequest, NextResponse } from 'next/server';
import { deleteProject, ProjectStorageError, readProject, updateProject } from '@/lib/studio/project-fs';

export const runtime='nodejs';
export const dynamic='force-dynamic';
type Context={params:Promise<{slug:string}>};
const local=(r:NextRequest)=>['localhost','127.0.0.1','::1'].includes(r.nextUrl.hostname.toLowerCase());
function failure(err:unknown) {
  return err instanceof ProjectStorageError
    ? NextResponse.json({error:err.message},{status:err.status})
    : NextResponse.json({error:'Project storage operation failed.'},{status:500});
}
export async function GET(request:NextRequest,{params}:Context) {
  if (!local(request)) return NextResponse.json({error:'Localhost only.'},{status:403});
  try { return NextResponse.json({project:await readProject((await params).slug)},{headers:{'Cache-Control':'no-store'}}); }
  catch(err) { return failure(err); }
}
export async function PUT(request:NextRequest,{params}:Context) {
  if (!local(request)) return NextResponse.json({error:'Localhost only.'},{status:403});
  if (Number(request.headers.get('content-length')||0)>5*1024*1024) return NextResponse.json({error:'Project exceeds 5 MB.'},{status:413});
  let value:unknown;
  try {value=await request.json();}
  catch { return NextResponse.json({error:'Invalid JSON.'},{status:400}); }
  if (!value || typeof value!=='object' || Array.isArray(value)) return NextResponse.json({error:'Expected project state.'},{status:400});
  const payload=value as Record<string,unknown>;
  try {
    const project=await updateProject((await params).slug,Number(payload.revision),payload.state);
    return NextResponse.json({project},{headers:{'Cache-Control':'no-store'}});
  } catch(err) { return failure(err); }
}
export async function DELETE(request:NextRequest,{params}:Context) {
  if (!local(request)) return NextResponse.json({error:'Localhost only.'},{status:403});
  try {await deleteProject((await params).slug);return NextResponse.json({ok:true});}
  catch(err){return failure(err);}
}
