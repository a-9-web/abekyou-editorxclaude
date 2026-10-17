import { NextRequest,NextResponse } from 'next/server';
import { listGeminiKeys,addGeminiKey,deleteGeminiKey,updateGeminiKey } from '@/lib/studio/gemini-key-vault';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'no-store, private'};
function local(request:NextRequest):boolean{
  return ['localhost','127.0.0.1','::1'].includes(request.nextUrl.hostname.toLowerCase()) &&
    !['cross-site','same-site'].includes(request.headers.get('sec-fetch-site')??'');
}
function errorResponse(error:unknown,status=400){
  const message=error instanceof Error?error.message:'Key vault request failed.';
  return NextResponse.json({error:message},{status,headers});
}
export async function GET(request:NextRequest){
  if(!local(request))return errorResponse(new Error('Gemini vault is available on localhost only.'),403);
  try{return NextResponse.json({keys:await listGeminiKeys()},{headers});}
  catch{return errorResponse(new Error('Unable to read the local Gemini key vault.'),500);}
}
export async function POST(request:NextRequest){
  if(!local(request))return errorResponse(new Error('Gemini vault is available on localhost only.'),403);
  if(Number(request.headers.get('content-length')||0)>3000)return errorResponse(new Error('Request is too large.'),413);
  let body:unknown;
  try{body=await request.json();}catch{return errorResponse(new Error('Invalid JSON.'));}
  if(!body||typeof body!=='object'||Array.isArray(body))return errorResponse(new Error('Expected key and label.'));
  const input=body as Record<string,unknown>;
  if(typeof input.key!=='string'||typeof input.label!=='string')return errorResponse(new Error('Expected key and label.'));
  try{
    // Centralized vault validation accepts both AIza and AQ prefixes; do not duplicate regexes here.
    const key=await addGeminiKey(input.key,input.label);
    return NextResponse.json({key},{status:201,headers});
  }catch(e){return errorResponse(e);}
}
export async function PATCH(request:NextRequest){
  if(!local(request))return errorResponse(new Error('Gemini vault is available on localhost only.'),403);
  let input:unknown;try{input=await request.json();}catch{return errorResponse(new Error('Invalid JSON.'));}
  if(!input||typeof input!=='object'||Array.isArray(input))return errorResponse(new Error('Expected key identifier.'));
  const {id,action}=input as Record<string,unknown>;
  if(typeof id!=='string'||!['activate','disable'].includes(String(action)))return errorResponse(new Error('Invalid key update.'));
  try{
    const key=await updateGeminiKey(id,action as 'activate'|'disable');
    return key?NextResponse.json({key},{headers}):errorResponse(new Error('Key not found.'),404);
  }catch(e){return errorResponse(e);}
}
export async function DELETE(request:NextRequest){
  if(!local(request))return errorResponse(new Error('Gemini vault is available on localhost only.'),403);
  let input:unknown;try{input=await request.json();}catch{return errorResponse(new Error('Invalid JSON.'));}
  const id=input&&typeof input==='object'&&!Array.isArray(input)?(input as Record<string,unknown>).id:undefined;
  if(typeof id!=='string')return errorResponse(new Error('Key ID is required.'));
  try{
    const deleted=await deleteGeminiKey(id);
    return deleted?NextResponse.json({deleted:true},{headers}):errorResponse(new Error('Key not found.'),404);
  }catch(e){return errorResponse(e);}
}
