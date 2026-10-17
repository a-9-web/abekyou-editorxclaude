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
  tick+=20_000;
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
    await finishGeminiKey(a.id,'rate-limited',20_000);
    await finishGeminiKey(b.id,'ok');
    expect((await listGeminiKeys()).find(k=>k.id===a.id)?.status).toBe('cooldown');
    tick+=4_600;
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
