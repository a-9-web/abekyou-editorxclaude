import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { readFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import { POST } from '@/app/api/studio/voice-kokoro/route';

const workerCalls = vi.hoisted(() => ({ calls: [] as string[][] }));
vi.mock('node:child_process', () => ({
  execFile: (_exe:string,args:string[],_options:unknown,cb:(error:null,out:string,stderr:string)=>void) => {
    workerCalls.calls.push(args);
    const wav=Buffer.alloc(44+48000);
    wav.write('RIFF',0); wav.writeUInt32LE(wav.length-8,4); wav.write('WAVE',8);
    wav.write('fmt ',12); wav.writeUInt32LE(16,16); wav.writeUInt16LE(1,20);
    wav.writeUInt16LE(1,22); wav.writeUInt32LE(24000,24); wav.writeUInt32LE(48000,28);
    wav.writeUInt16LE(2,32); wav.writeUInt16LE(16,34);
    wav.write('data',36); wav.writeUInt32LE(48000,40);
    import('node:fs/promises').then(fs=>fs.writeFile(args[3],wav))
      .then(()=>cb(null,'','')).catch(()=>cb(null,'',''));
  },
}));
async function call(body:unknown, origin='http://localhost:3000') {
  return POST(new NextRequest(origin+'/api/studio/voice-kokoro',{
    method:'POST',body:JSON.stringify(body),headers:{'content-type':'application/json'},
  }));
}

describe('Kokoro 82M CPU voice production API contract',()=>{
  it('rejects unsupported voices or out-of-bounds text without starting inference',async()=>{
    workerCalls.calls=[];
    for(const bad of [
      {voice:'af_fake',text:'Hello.'},
      {voice:'af_heart',text:''},
      {voice:'am_michael',text:'a'.repeat(3001)},
    ]) {
      const response=await call(bad);
      expect(response.status).toBe(400);
    }
    expect(workerCalls.calls).toHaveLength(0);
  });
  it('enforces localhost-only inference access',async()=>{
    const res=await call({voice:'af_heart',text:'Hello.'},'https://example.com');
    expect(res.status).toBe(403);
  });
  it('executes local Kokoro worker, validates the resulting WAV and reports PCM duration',async()=>{
    workerCalls.calls=[];
    const result=await call({voice:'am_michael',text:'A real documentary narration.'});
    expect(result.status).toBe(200);
    const body=await result.json();
    expect(body.url).toMatch(/^\/uploads\/audio\/kokoro-[a-z0-9-]+\.wav$/i);
    expect(body.durationSeconds).toBe(1);
    expect(body.wordTimingStatus).toBe('estimated');
    expect(workerCalls.calls).toHaveLength(1);
    expect(workerCalls.calls[0][0]).toContain('kokoro_voice.mjs');
    expect(workerCalls.calls[0][1]).toBe('am_michael');
    expect(workerCalls.calls[0][2]).toBe('A real documentary narration.');
    const f=path.join(process.cwd(),'public',body.url.slice(1));
    try { expect((await readFile(f)).subarray(0,4).toString()).toBe('RIFF'); }
    finally { await unlink(f); }
  });
});
