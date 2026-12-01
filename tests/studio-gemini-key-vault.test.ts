import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {readFile,rm,stat} from 'node:fs/promises';
import path from 'node:path';
import {NextRequest} from 'next/server';
import {
  GEMINI_VAULT_PATH,maskGeminiKey,normalizeGeminiKeyInput,isPlausibleGeminiKey,addGeminiKey,listGeminiKeys,deleteGeminiKey,
  updateGeminiKey,acquireGeminiKey,finishGeminiKey,runGeminiKeyPool,
} from '@/lib/studio/gemini-key-vault';
import {GET,POST,PATCH,DELETE} from '@/app/api/studio/gemini-keys/route';
const keyOne='AIza'+ 'A'.repeat(35);
const keyTwo='AIza'+ 'B'.repeat(35);
const aqKey='AQ'+ 'C'.repeat(31)+'84xP';
// Modern auth keys use the dotted AQ. prefix (AQ.Ab...), not AQ alone.
const dottedAuthKey='AQ.Ab'+ 'd-f_G.h~9'.repeat(4)+'84xP';
const req=(method:string,body?:unknown,hostname='localhost')=>new NextRequest(
  'http://'+hostname+':3000/api/studio/gemini-keys',{
    method,headers:method==='GET'?undefined:{'Content-Type':'application/json'},
    body:body===undefined?undefined:JSON.stringify(body),
  });
let tick=1_000_000;
const initialEnv=process.env.GEMINI_API_KEY;
beforeEach(async()=>{
  expect(GEMINI_VAULT_PATH).toContain('.studio-private-test');
  await rm(path.dirname(GEMINI_VAULT_PATH),{recursive:true,force:true});
  tick+=20_500;
  vi.spyOn(Date,'now').mockImplementation(()=>tick);
  delete process.env.GEMINI_API_KEY;
});
afterEach(async()=>{
  await rm(path.dirname(GEMINI_VAULT_PATH),{recursive:true,force:true});
  vi.restoreAllMocks();
  if(initialEnv===undefined)delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY=initialEnv;
});
describe('Gemini key vault private storage and automatic rotation',()=>{
  it('auto-creates a private, non-public vault without committing secrets',async()=>{
    expect(await listGeminiKeys()).toEqual([]);
    expect(JSON.parse(await readFile(GEMINI_VAULT_PATH,'utf8'))).toEqual([]);
    expect(GEMINI_VAULT_PATH).not.toContain(path.sep+'public'+path.sep);
    if(process.platform!=='win32')expect((await stat(GEMINI_VAULT_PATH)).mode&0o077).toBe(0);
  });
  it('adds masked credentials, rejects duplicates and removes by ID',async()=>{
    const added=await addGeminiKey(keyOne,'Account 1');
    expect(JSON.stringify(added)).not.toContain(keyOne);
    expect(added.maskedKey).toMatch(/^AIza/);
    expect(added).toMatchObject({label:'Account 1',status:'active',totalCalls:0});
    const raw=await readFile(GEMINI_VAULT_PATH,'utf8');
    expect(raw).toContain(keyOne);
    await expect(addGeminiKey(keyOne,'duplicate')).rejects.toThrow('already stored');
    expect(await deleteGeminiKey(added.id)).toBe(true);
    expect(await listGeminiKeys()).toHaveLength(0);
  });
  it('accepts AQ-prefixed credentials and masks the first 6 and last 4 characters',async()=>{
    expect(maskGeminiKey(keyOne)).toBe(keyOne.slice(0,6)+'…'+keyOne.slice(-4));
    expect(maskGeminiKey(aqKey)).toBe(aqKey.slice(0,6)+'…84xP');
    const stored=await addGeminiKey(aqKey,'Cloud account AQ');
    expect(stored.maskedKey).toBe(aqKey.slice(0,6)+'…84xP');
    expect(stored.label).toBe('Cloud account AQ');
    expect(JSON.stringify(stored)).not.toContain(aqKey);
    const list=await listGeminiKeys();
    expect(list).toEqual([stored]);
    expect(JSON.stringify(list)).not.toContain(aqKey);
    expect((await readFile(GEMINI_VAULT_PATH,'utf8')).includes(aqKey)).toBe(true);
    await expect(addGeminiKey(aqKey,'duplicate AQ')).rejects.toThrow('already stored');
  });
  it('accepts genuine-format dotted AQ.Ab keys through the actual POST route and masks them',async()=>{
    expect(isPlausibleGeminiKey(dottedAuthKey)).toBe(true);
    const res=await POST(req('POST',{label:'2026 authorization key',key:dottedAuthKey}));
    expect(res.status).toBe(201);
    const body=await res.json();
    expect(body.key.maskedKey).toBe(dottedAuthKey.slice(0,6)+'…84xP');
    expect(JSON.stringify(body)).not.toContain(dottedAuthKey);
    const list=await GET(req('GET'));
    expect(list.status).toBe(200);
    expect(JSON.stringify(await list.json())).not.toContain(dottedAuthKey);
    expect((await readFile(GEMINI_VAULT_PATH,'utf8')).includes(dottedAuthKey)).toBe(true);
    await expect(addGeminiKey(dottedAuthKey,'duplicate')).rejects.toThrow('already stored');
  });
  it('handles an API key copied with GEMINI_API_KEY= and quotes from .env.local',async()=>{
    expect(normalizeGeminiKeyInput(' GEMINI_API_KEY="'+dottedAuthKey+'" ')).toBe(dottedAuthKey);
    const added=await addGeminiKey('GEMINI_API_KEY="'+dottedAuthKey+'"','Pasted env value');
    expect(added.maskedKey).toBe(dottedAuthKey.slice(0,6)+'…84xP');
    expect((await listGeminiKeys())[0].label).toBe('Pasted env value');
  });
  it('rejects incomplete, multiline or non-ASCII credentials without enforcing prefixes',async()=>{
    for(const candidate of ['AIzaTooShort','AQ.TooShort','', 'AQ.'+'x'.repeat(15)+'\nInjected',
      'AQ.'+'x'.repeat(16)+' space','AQ.'+'x'.repeat(15)+'💥']){
      await expect(addGeminiKey(candidate,'Invalid')).rejects.toThrow('Paste a complete Gemini API key');
    }
    expect(await listGeminiKeys()).toEqual([]);
  });
  it('leases independent available keys and cools down a rate-limited credential',async()=>{
    const a=await addGeminiKey(keyOne,'A'),b=await addGeminiKey(keyTwo,'B');
    const first=await acquireGeminiKey();
    expect(first.lease?.id).toBe(a.id);
    const second=await acquireGeminiKey();
    expect(second.lease?.id).toBe(b.id);
    await finishGeminiKey(a.id,'rate-limited',40_000);
    await finishGeminiKey(b.id,'ok');
    expect((await listGeminiKeys()).find(k=>k.id===a.id)?.status).toBe('cooldown');
    tick+=20_500;
    expect((await acquireGeminiKey()).lease?.id).toBe(b.id);
    await finishGeminiKey(b.id,'ok');
    tick+=21_000;
    expect((await listGeminiKeys()).find(k=>k.id===a.id)?.status).toBe('active');
    expect((await listGeminiKeys()).find(k=>k.id===b.id)?.totalCalls).toBe(2);
  });
  it('fails over after provider 429 to another ready key without returning raw credentials',async()=>{
    await addGeminiKey(keyOne,'First');await addGeminiKey(keyTwo,'Second');
    const called:string[]=[];
    const outcome=await runGeminiKeyPool(async secret=>{
      called.push(secret);
      return new Response('{}',{status:called.length===1?429:200});
    });
    expect(outcome.response?.status).toBe(200);
    expect(called).toEqual([keyOne,keyTwo]);
    const statuses=(await listGeminiKeys()).map(k=>k.status);
    expect(statuses).toEqual(['cooldown','active']);
    expect(JSON.stringify(outcome)).not.toContain(keyOne);
  });
  it('uses account names and distinct keys as independent buckets without project IDs',async()=>{
    const accounts=[
      await addGeminiKey(keyOne,'Google account one'),
      await addGeminiKey(keyTwo,'Google account two'),
      await addGeminiKey('AIza'+'E'.repeat(35),'Google account three'),
    ];
    const attempted:string[]=[];
    const result=await runGeminiKeyPool(async secret=>{
      attempted.push(secret);
      return new Response('{}',{status:attempted.length<3?429:200});
    },'gemini-3.8-flash-tts');
    expect(result.response?.status).toBe(200);
    expect(attempted).toEqual([keyOne,keyTwo,'AIza'+'E'.repeat(35)]);
    const listed=await listGeminiKeys();
    expect(listed.map(item=>item.label)).toEqual(accounts.map(item=>item.label));
    expect(listed.every(item=>!item.projectId)).toBe(true);
    expect(listed.map(item=>item.totalCalls)).toEqual([1,1,1]);
  });
  it('shares model quota cooldowns across keys in the same Google project without retrying siblings',async()=>{
    const a=await addGeminiKey(keyOne,'Project A key 1','shared-project');
    const b=await addGeminiKey(keyTwo,'Project A key 2','shared-project');
    const c=await addGeminiKey('AIza'+'D'.repeat(35),'Project B key','other-project');
    const called:string[]=[];
    const outcome=await runGeminiKeyPool(async secret=>{
      called.push(secret);
      if(secret===keyOne)return new Response(JSON.stringify({error:{
        status:'RESOURCE_EXHAUSTED',message:'per-minute quota exhausted',
        details:[
          {'@type':'type.googleapis.com/google.rpc.RetryInfo',retryDelay:'286s'},
          {'@type':'type.googleapis.com/google.rpc.QuotaFailure',violations:[{
            quotaId:'GenerateRequestsPerMinutePerProjectPerModel-FreeTier',
            quotaMetric:'generativelanguage.googleapis.com/generate_requests',
            description:'requests per minute per project',
          }]},
        ],
      }}),{status:429});
      return new Response('{}',{status:200});
    },'gemini-3.8-flash-tts');
    expect(outcome.response?.status).toBe(200);
    expect(called).toEqual([keyOne,'AIza'+'D'.repeat(35)]);
    const listed=await listGeminiKeys();
    expect(listed.find(item=>item.id===a.id)).toMatchObject({status:'cooldown',totalCalls:1,rateLimitedCalls:1});
    expect(listed.find(item=>item.id===b.id)).toMatchObject({status:'cooldown',totalCalls:0});
    expect(listed.find(item=>item.id===c.id)).toMatchObject({status:'active',totalCalls:1,successfulCalls:1});
  });
  it('shows and tracks the default GEMINI_API_KEY environment credential',async()=>{
    process.env.GEMINI_API_KEY=keyTwo;
    const before=await listGeminiKeys();
    const envBefore=before.find(item=>item.source==='environment');
    expect(envBefore).toMatchObject({id:'env-key',label:'Default environment key',maskedKey:keyTwo.slice(0,6)+'…'+keyTwo.slice(-4)});
    const lease=await acquireGeminiKey();
    expect(lease.lease?.id).toBe('env-key');
    await finishGeminiKey('env-key','ok',0,undefined,'gemini-3.8-flash-tts');
    const after=await listGeminiKeys();
    const envAfter=after.find(item=>item.source==='environment');
    expect(envAfter?.totalCalls).toBe((envBefore?.totalCalls??0)+1);
    expect(envAfter?.successfulCalls).toBe((envBefore?.successfulCalls??0)+1);
    expect(envAfter?.lastStatusCode).toBe(200);
    expect(JSON.stringify(envAfter)).not.toContain(keyTwo);
  });
  it('enforces the shared 20-second project pacing interval across its keys',async()=>{
    const a=await addGeminiKey(keyOne,'Project key A','shared-project');
    const b=await addGeminiKey(keyTwo,'Project key B','shared-project');
    const first=await acquireGeminiKey(new Set(),'gemini-3.8-flash-tts');
    expect(first.lease?.id).toBe(a.id);
    await finishGeminiKey(a.id,'ok',0,undefined,'gemini-3.8-flash-tts');
    const waiting=await acquireGeminiKey(new Set(),'gemini-3.8-flash-tts');
    expect(waiting.lease).toBeUndefined();
    expect(waiting.availability?.nextRetryMs).toBe(20_500);
    expect(waiting.availability?.configured).toBe(2);
    tick+=20_500;
    const next=await acquireGeminiKey(new Set(),'gemini-3.8-flash-tts');
    expect(next.lease?.id).toBe(b.id);
  });
  it('marks a rejected default environment key invalid and does not keep retrying it',async()=>{
    process.env.GEMINI_API_KEY=keyTwo;
    const outcome=await runGeminiKeyPool(async()=>new Response(JSON.stringify({
      error:{status:'PERMISSION_DENIED',message:'Model access denied for this key.'},
    }),{status:403}),'gemini-3.8-flash-tts');
    expect(outcome.response).toBeNull();
    expect(outcome.configured).toBe(0);
    expect(outcome.diagnostic?.statusCode).toBe(403);
    expect((await listGeminiKeys()).find(item=>item.source==='environment')?.status).toBe('invalid');
  });
  it('disables invalid credentials and allows explicit reactivation',async()=>{
    const a=await addGeminiKey(keyOne,'A');
    const lease=await acquireGeminiKey();expect(lease.lease?.id).toBe(a.id);
    await finishGeminiKey(a.id,'invalid');
    expect((await listGeminiKeys())[0].status).toBe('invalid');
    expect((await updateGeminiKey(a.id,'activate'))?.status).toBe('active');
  });
});
describe('localhost vault management API',()=>{
  it('returns only masked metadata; supports add, disable and delete',async()=>{
    const created=await POST(req('POST',{label:'Studio Main',key:keyOne}));
    expect(created.status).toBe(201);
    const output=await created.json();
    expect(JSON.stringify(output)).not.toContain(keyOne);
    expect(output.key.id).toBeTruthy();
    const fetched=await GET(req('GET'));
    expect(JSON.stringify(await fetched.json())).not.toContain(keyOne);
    const disabled=await PATCH(req('PATCH',{id:output.key.id,action:'disable'}));
    expect((await disabled.json()).key.status).toBe('invalid');
    const deleted=await DELETE(req('DELETE',{id:output.key.id}));
    expect((await deleted.json()).deleted).toBe(true);
  });
  it('stores and updates Google project IDs through the management API',async()=>{
    const created=await POST(req('POST',{label:'Project grouped key',key:keyOne,projectId:'google-project-123'}));
    expect(created.status).toBe(201);
    const item=(await created.json()).key;
    expect(item.projectId).toBe('google-project-123');
    const updated=await PATCH(req('PATCH',{id:item.id,action:'set-project',projectId:'google-project-456'}));
    expect((await updated.json()).key.projectId).toBe('google-project-456');
    const deleted=await DELETE(req('DELETE',{id:item.id}));
    expect((await deleted.json()).deleted).toBe(true);
  });
  it('renames a saved account without changing its credential or usage',async()=>{
    const created=await POST(req('POST',{label:'Old account name',key:keyOne}));
    expect(created.status).toBe(201);
    const saved=(await created.json()).key;
    const renamed=await PATCH(req('PATCH',{id:saved.id,action:'rename',label:'Narrator account 1'}));
    expect(renamed.status).toBe(200);
    expect((await renamed.json()).key).toMatchObject({
      id:saved.id,
      label:'Narrator account 1',
      maskedKey:saved.maskedKey,
      totalCalls:0,
    });
  });
  it('accepts AQ keys through the management API without returning unmasked material',async()=>{
    const response=await POST(req('POST',{label:'Account AQ',key:aqKey}));
    expect(response.status).toBe(201);
    const created=await response.json();
    expect(created.key.maskedKey).toBe(aqKey.slice(0,6)+'…84xP');
    expect(JSON.stringify(created)).not.toContain(aqKey);
    const listed=await GET(req('GET'));
    expect(listed.status).toBe(200);
    expect(JSON.stringify(await listed.json())).not.toContain(aqKey);
    expect((await DELETE(req('DELETE',{id:created.key.id}))).status).toBe(200);
  });
  it('rejects nonlocal access and malformed keys without persisting them',async()=>{
    const remote=await GET(req('GET',undefined,'example.com'));
    expect(remote.status).toBe(403);
    const bad=await POST(req('POST',{label:'bad',key:'not-a-gemini-key'}));
    expect(bad.status).toBe(400);
    expect(await listGeminiKeys()).toHaveLength(0);
  });
});
