import { NextRequest,NextResponse } from 'next/server';
import {mkdir,readFile,rename,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {DEFAULT_CHANNEL_STYLES,normalizeChannelStyles,type ChannelStyle} from '@/lib/studio/channel-styles';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const store=path.join(process.cwd(),'public','storage','channel_styles.json');
const local=(req:NextRequest)=>['localhost','127.0.0.1','::1'].includes(req.nextUrl.hostname.toLowerCase());
async function load(){
  try {return normalizeChannelStyles(JSON.parse(await readFile(store,'utf8')).styles);}
  catch(err){
    if((err as NodeJS.ErrnoException).code!=='ENOENT')throw err;
    const styles=DEFAULT_CHANNEL_STYLES.map(s=>({...s}));
    await mkdir(path.dirname(store),{recursive:true});
    try{await writeFile(store,JSON.stringify({styles},null,2)+'\n',{flag:'wx'});}
    catch(e){if((e as NodeJS.ErrnoException).code!=='EEXIST')throw e;}
    return styles;
  }
}
export async function GET(request:NextRequest){
  if(!local(request))return NextResponse.json({error:'Localhost only.'},{status:403});
  try{return NextResponse.json({styles:await load()},{headers:{'Cache-Control':'no-store'}});}
  catch{return NextResponse.json({error:'Could not load channel styles.'},{status:500});}
}
export async function PUT(request:NextRequest){
  if(!local(request))return NextResponse.json({error:'Localhost only.'},{status:403});
  if(Number(request.headers.get('content-length')||0)>320000)return NextResponse.json({error:'Style data too large.'},{status:413});
  let styles:ChannelStyle[];
  try{
    const body=await request.json() as {styles?:unknown};
    styles=normalizeChannelStyles(body?.styles);
    if(!styles.length)throw new Error('At least one style is required.');
    const systemIds=DEFAULT_CHANNEL_STYLES.map(s=>s.id);
    if(systemIds.some(id=>!styles.some(s=>s.id===id)))
      throw new Error('Built-in channel styles cannot be deleted.');
  }catch(err){return NextResponse.json({error:err instanceof Error?err.message:'Invalid style data.'},{status:400});}
  const temp=store+'.'+randomBytes(5).toString('hex')+'.tmp';
  try{
    await mkdir(path.dirname(store),{recursive:true});
    await writeFile(temp,JSON.stringify({styles},null,2)+'\n');
    await rename(temp,store);
    return NextResponse.json({styles},{headers:{'Cache-Control':'no-store'}});
  }catch{return NextResponse.json({error:'Could not save channel styles.'},{status:500});}
  finally{await rm(temp,{force:true}).catch(()=>{});}
}
