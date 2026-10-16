import { afterEach,describe,expect,it } from 'vitest';
import { createProject,adoptMedia,PROJECT_ROOT } from '@/lib/studio/project-fs';
import { randomBytes } from 'node:crypto';
import { mkdir,readFile,writeFile,rm } from 'node:fs/promises';
import path from 'node:path';
const owned:string[]=[];
const temporary:string[]=[];
afterEach(async()=>{
  for(const slug of owned.splice(0))await rm(path.join(PROJECT_ROOT,slug),{recursive:true,force:true});
  for(const file of temporary.splice(0))await rm(file,{force:true});
});
describe('Project-isolated numbered production voice files',()=>{
  it('copies generated WAV into owning project under a deterministic scene number and engine',async()=>{
    const a=await createProject('Voice A '+randomBytes(4).toString('hex'));
    const b=await createProject('Voice B '+randomBytes(4).toString('hex'));owned.push(a.slug,b.slug);
    const name='voice-'+randomBytes(5).toString('hex')+'.wav';
    const input=path.join(process.cwd(),'public','uploads','audio',name);
    await mkdir(path.dirname(input),{recursive:true});await writeFile(input,'sample WAV bytes');temporary.push(input);
    const output=await adoptMedia(a.slug,'/uploads/audio/'+name,'audio','scene-01-kokoro.wav');
    expect(output.url).toBe('/projects/'+a.slug+'/audio/scene-01-kokoro.wav');
    expect(await readFile(path.join(PROJECT_ROOT,a.slug,'audio','scene-01-kokoro.wav'),'utf8')).toBe('sample WAV bytes');
    await expect(readFile(path.join(PROJECT_ROOT,b.slug,'audio','scene-01-kokoro.wav'))).rejects.toMatchObject({code:'ENOENT'});
  });
  it('rejects traversal-like or extension-mismatched destination filenames',async()=>{
    const a=await createProject('Voice validation '+randomBytes(4).toString('hex'));owned.push(a.slug);
    await expect(adoptMedia(a.slug,'/uploads/audio/example.wav','audio','../evil.wav')).rejects.toMatchObject({status:400});
    await expect(adoptMedia(a.slug,'/uploads/audio/example.wav','audio','scene-01-edge.mp3')).rejects.toMatchObject({status:400});
  });
});
