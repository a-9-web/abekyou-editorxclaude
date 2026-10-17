import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile, chmod, rm } from 'node:fs/promises';
import path from 'node:path';

/** Never put API credentials under Next.js public/: it would expose them at a URL. */
// Unit tests must never read or mutate a developer's real saved API keys.
const storeFolder = process.env.NODE_ENV === 'test'
  ? path.join('.studio-private-test', String(process.env.VITEST_WORKER_ID||process.pid))
  : '.studio-private';
export const GEMINI_VAULT_PATH = path.join(process.cwd(), storeFolder, 'gemini_keys.json');
export type GeminiKeyStatus = 'active' | 'cooldown' | 'invalid';
export interface StoredGeminiKey {
  id: string;
  key: string;
  label: string;
  maskedKey: string;
  status: GeminiKeyStatus;
  cooldownUntil?: number;
  totalCalls: number;
  lastUsedAt?: number;
  createdAt: number;
}
export type PublicGeminiKey = Omit<StoredGeminiKey,'key'>;
export const GEMINI_KEY_INTERVAL_MS = 4_500;
const MAX_KEYS = 30;
/**
 * Google API credentials are opaque. Auth keys now commonly start with "AQ."
 * and Google may change their encoding again. Validate only safe input shape;
 * Google's API is the authority on whether a key is legitimate or authorized.
 * Non-whitespace printable ASCII also prevents CRLF injection into HTTP headers.
 */
export function normalizeGeminiKeyInput(input:string):string {
  let key=input.trim();
  // Users often paste an entire .env.local assignment instead of just its value.
  key=key.replace(/^(?:export\s+)?(?:GEMINI_API_KEY|GOOGLE_API_KEY)\s*=\s*/,'').trim();
  if((key.startsWith('"')&&key.endsWith('"'))||
      (key.startsWith("'")&&key.endsWith("'")))key=key.slice(1,-1);
  return key.trim();
}
export function isPlausibleGeminiKey(value:string):boolean {
  // Do not guess the credential's prefix, suffix length, or separator alphabet.
  return value.length>=16 && value.length<=512 && /^[\x21-\x7e]+$/.test(value);
}
const inflight = new Set<string>();
let serial:Promise<void> = Promise.resolve();
const envKeyId='env-key';
const envUsed = { last:0, calls:0 };

function transaction<T>(action:()=>Promise<T>):Promise<T>{
  const pending=serial.then(action,action);
  serial=pending.then(()=>{},()=>{});
  return pending;
}
export function maskGeminiKey(key:string):string { return key.slice(0,6)+'…'+key.slice(-4); }
async function loadUnsafe():Promise<StoredGeminiKey[]>{
  try {
    const raw=JSON.parse(await readFile(GEMINI_VAULT_PATH,'utf8')) as unknown;
    if(!Array.isArray(raw))throw new Error('Gemini vault is not an array.');
    return raw as StoredGeminiKey[];
  } catch(error) {
    if((error as NodeJS.ErrnoException).code !== 'ENOENT')throw error;
    await mkdir(path.dirname(GEMINI_VAULT_PATH),{recursive:true,mode:0o700});
    try {await writeFile(GEMINI_VAULT_PATH,'[]\n',{flag:'wx',mode:0o600});}
    catch(err){if((err as NodeJS.ErrnoException).code!=='EEXIST')throw err;}
    return JSON.parse(await readFile(GEMINI_VAULT_PATH,'utf8')) as StoredGeminiKey[];
  }
}
async function saveUnsafe(keys:StoredGeminiKey[]):Promise<void>{
  await mkdir(path.dirname(GEMINI_VAULT_PATH),{recursive:true,mode:0o700});
  const tmp=GEMINI_VAULT_PATH+'.'+randomUUID()+'.tmp';
  try{
    await writeFile(tmp,JSON.stringify(keys,null,2)+'\n',{mode:0o600});
    await chmod(tmp,0o600).catch(()=>{});
    await rename(tmp,GEMINI_VAULT_PATH);
  }finally{await rm(tmp,{force:true}).catch(()=>{});}
}
function normalizeExpired(keys:StoredGeminiKey[],now:number):boolean{
  let changed=false;
  for(const key of keys){
    if(key.status==='cooldown' && (key.cooldownUntil??0)<=now){
      key.status='active';delete key.cooldownUntil;changed=true;
    }
  }
  return changed;
}
export async function listGeminiKeys():Promise<PublicGeminiKey[]>{
  return transaction(async()=>{
    const keys=await loadUnsafe();
    if(normalizeExpired(keys,Date.now()))await saveUnsafe(keys);
    return keys.map(({key:secret,...publicFields})=>{void secret;return {...publicFields};});
  });
}
export async function addGeminiKey(value:string,label:string):Promise<PublicGeminiKey>{
  const secret=normalizeGeminiKeyInput(value);
  if(!isPlausibleGeminiKey(secret))
    throw new Error('Paste a complete Gemini API key (16–512 characters, no spaces or line breaks).');
  if(!label.trim()||label.trim().length>80)throw new Error('Label must be 1–80 characters.');
  return transaction(async()=>{
    const keys=await loadUnsafe();
    if(keys.length>=MAX_KEYS)throw new Error('Key vault supports at most 30 keys.');
    if(keys.some(k=>k.key===secret))throw new Error('This Gemini key is already stored.');
    const item:StoredGeminiKey={
      id:randomUUID(),key:secret,label:label.trim(),maskedKey:maskGeminiKey(secret),
      status:'active',totalCalls:0,createdAt:Date.now(),
    };
    keys.push(item);await saveUnsafe(keys);
    const {key:discard,...safe}=item;void discard;return safe;
  });
}
export async function deleteGeminiKey(id:string):Promise<boolean>{
  return transaction(async()=>{
    const keys=await loadUnsafe();
    const index=keys.findIndex(k=>k.id===id);
    if(index<0)return false;
    if(inflight.has(id))throw new Error('This key is processing a request. Try again after it finishes.');
    keys.splice(index,1);await saveUnsafe(keys);return true;
  });
}
export async function updateGeminiKey(id:string,action:'activate'|'disable'):Promise<PublicGeminiKey|null>{
  return transaction(async()=>{
    const keys=await loadUnsafe(),found=keys.find(k=>k.id===id);
    if(!found)return null;
    if(inflight.has(id))throw new Error('Cannot modify a key during synthesis.');
    found.status=action==='activate'?'active':'invalid';
    delete found.cooldownUntil;await saveUnsafe(keys);
    const {key:secret,...safe}=found;void secret;return safe;
  });
}

export interface KeyLease { id:string; apiKey:string; label:string; }
export interface KeyAvailability {
  nextRetryMs:number;
  configured:number;
}
export type AcquireResult={lease:KeyLease;availability?:never}|{lease?:never;availability:KeyAvailability};
function retryMs(keys:StoredGeminiKey[],now:number):number {
  const delays=keys.filter(k=>k.status!=='invalid').map(k=>Math.max(0,
    k.status==='cooldown'?(k.cooldownUntil??now)-now:0,
    (k.lastUsedAt??0)+GEMINI_KEY_INTERVAL_MS-now,
    inflight.has(k.id)?1_500:0));
  return delays.length?Math.max(1000,Math.min(...delays)):15_000;
}
export async function acquireGeminiKey(exclude:ReadonlySet<string>=new Set()):Promise<AcquireResult>{
  return transaction(async()=>{
    const keys=await loadUnsafe();
    const now=Date.now();
    const changed=normalizeExpired(keys,now);
    // Least-recently-used key distribution, with independent per-key pacing.
    const ready=keys.filter(k=>k.status==='active'&&!exclude.has(k.id)&&
      !inflight.has(k.id)&&now-(k.lastUsedAt??0)>=GEMINI_KEY_INTERVAL_MS)
      .sort((a,b)=>(a.lastUsedAt??0)-(b.lastUsedAt??0));
    const selected=ready[0];
    if(selected){
      selected.lastUsedAt=now;selected.totalCalls+=1;
      inflight.add(selected.id);
      await saveUnsafe(keys);
      return {lease:{id:selected.id,apiKey:selected.key,label:selected.label}};
    }
    if(changed)await saveUnsafe(keys);
    const fallback=process.env.GEMINI_API_KEY?.trim();
    if(fallback&&!exclude.has(envKeyId)&&!inflight.has(envKeyId)&&
      now-envUsed.last>=GEMINI_KEY_INTERVAL_MS){
      inflight.add(envKeyId);envUsed.last=now;envUsed.calls++;
      if(changed)await saveUnsafe(keys);
      return {lease:{id:envKeyId,apiKey:fallback,label:'Environment key'}};
    }
    const remaining=keys.filter(k=>!exclude.has(k.id));
    const delay=remaining.length?retryMs(remaining,now):15_000;
    if(fallback&&!exclude.has(envKeyId)){
      return {availability:{
        nextRetryMs:Math.min(delay,Math.max(1000,envUsed.last+GEMINI_KEY_INTERVAL_MS-now)),
        configured:keys.length+1,
      }};
    }
    return {availability:{nextRetryMs:delay,configured:keys.length+(fallback?1:0)}};
  });
}
export async function finishGeminiKey(id:string,outcome:'ok'|'rate-limited'|'invalid'|'transient',cooldownMs=60_000):Promise<void>{
  await transaction(async()=>{
    inflight.delete(id);
    if(id===envKeyId)return;
    const keys=await loadUnsafe(),found=keys.find(k=>k.id===id);
    if(!found)return;
    if(outcome==='rate-limited'||outcome==='transient'){
      found.status='cooldown';found.cooldownUntil=Date.now()+Math.max(5_000,Math.min(300_000,cooldownMs));
    }else if(outcome==='invalid'){found.status='invalid';delete found.cooldownUntil;}
    await saveUnsafe(keys);
  });
}
export interface GeminiPoolResult {response:Response|null; retryAfterMs:number;configured:number; }
export async function runGeminiKeyPool(request:(apiKey:string)=>Promise<Response>):Promise<GeminiPoolResult>{
  const attempted=new Set<string>();
  for(let attempts=0;attempts<MAX_KEYS+1;attempts++){
    const candidate=await acquireGeminiKey(attempted);
    if(!candidate.lease){
      return {response:null,retryAfterMs:candidate.availability?.nextRetryMs??15000,configured:candidate.availability?.configured??0};
    }
    const lease=candidate.lease;attempted.add(lease.id);
    let outcome:'ok'|'rate-limited'|'invalid'|'transient'='ok';
    let wait=60_000;
    try{
      const response=await request(lease.apiKey);
      if(response.status===429){
        outcome='rate-limited';
        const header=response.headers.get('retry-after');
        const sec=header?Number(header):NaN;
        if(Number.isFinite(sec)&&sec>=0)wait=Math.min(300_000,Math.max(5_000,sec*1000));
      }else if(response.status===401||response.status===403){outcome='invalid';}
      else if(response.status>=500){outcome='transient';wait=15_000;}
      else return {response,retryAfterMs:0,configured:attempted.size};
    }catch(err){
      outcome='transient';wait=15_000;
      // Temporary failures may be specific to this provider attempt.
      if(attempts>=MAX_KEYS)throw err;
    }finally{
      await finishGeminiKey(lease.id,outcome,wait);
    }
  }
  return {response:null,retryAfterMs:60_000,configured:attempted.size};
}
