import { afterEach,describe,expect,it,vi } from 'vitest';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { mkdir,readFile,rm,writeFile } from 'node:fs/promises';
import { createProject, PROJECT_ROOT } from '@/lib/studio/project-fs';
import { studioExportTarget,studioExportRecord } from '@/lib/studio/export-target';
import { computeTotalFrames } from '@/src/timeline';

vi.mock('@remotion/bundler',()=>({bundle:vi.fn().mockResolvedValue('http://test-bundle')}));
vi.mock('@remotion/renderer',()=>({
  selectComposition:vi.fn().mockResolvedValue({id:'ProductVideo-1080p-16-9',width:1920,height:1080,fps:30,durationInFrames:90}),
  renderMedia:vi.fn(async ({outputLocation}:{outputLocation:string})=>{
    await mkdir(path.dirname(outputLocation),{recursive:true});
    await writeFile(outputLocation,Buffer.from('mock-mp4-payload'));
  }),
  makeCancelSignal:vi.fn(()=>({cancelSignal:()=>{},cancel:vi.fn()})),
}));
const owned:string[]=[];
afterEach(async()=>{
  await Promise.all(owned.splice(0).map(slug=>rm(path.join(PROJECT_ROOT,slug),{recursive:true,force:true})));
});
async function render(payload:unknown){
  const {POST}=await import('@/app/api/render/route');
  const {NextRequest}=await import('next/server');
  return POST(new NextRequest('http://localhost:3000/api/render',{
    method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload),
  }));
}
async function events(response:Response){
  const body=await response.text();
  return body.trim().split('\n').filter(Boolean).map(line=>JSON.parse(line) as {type:string;videoUrl?:string;filename?:string;progress?:number});
}
const clips=[{plotName:'Scene',text:'',imageUrl:'/uploads/image/base.png',audioUrl:'/uploads/audio/voice.mp3',duration:3,index:0,totalClips:1}];
const request={clips,resolution:'1080p',aspectRatio:'16:9',subtitles:[]};
describe('Step 6 — project-scoped MP4 rendering',()=>{
  it('publishes only to the owning project and returns project URL through NDJSON',async()=>{
    const a=await createProject('Export A '+randomBytes(4).toString('hex'));
    const b=await createProject('Export B '+randomBytes(4).toString('hex'));
    owned.push(a.slug,b.slug);
    const response=await render({...request,projectSlug:a.slug});
    expect(response.status).toBe(200);
    const stream=await events(response);
    expect(stream.some(event=>event.type==='progress')).toBe(true);
    const done=stream.findLast(event=>event.type==='done');
    expect(done).toMatchObject({videoUrl:'/projects/'+a.slug+'/exports/final_'+a.slug+'_1080p.mp4',
      filename:'final_'+a.slug+'_1080p.mp4'});
    const output=studioExportTarget(a.slug,'1080p');
    expect(await readFile(output.file,'utf8')).toBe('mock-mp4-payload');
    await expect(readFile(studioExportTarget(b.slug,'1080p').file)).rejects.toMatchObject({code:'ENOENT'});
  });
  it('prevents path traversal and cannot create render files for nonexistent projects',async()=>{
    expect(studioExportTarget('film-abc','720p').url).toBe('/projects/film-abc/exports/final_film-abc_720p.mp4');
    expect(()=>studioExportTarget('../outside','720p')).toThrow();
    const bad=await render({...request,projectSlug:'../outside'});
    expect(bad.status).toBe(400);
    const missing=await render({...request,projectSlug:'nonexistent-film-abc'});
    expect(missing.status).toBe(404);
  });
  it('returns complete resolution and timestamp manifest metadata',()=>{
    const record=studioExportRecord('film-abc','720p','2026-10-16T12:00:00.000Z');
    expect(record).toEqual({url:'/projects/film-abc/exports/final_film-abc_720p.mp4',
      filename:'final_film-abc_720p.mp4',resolution:'720p',timestamp:'2026-10-16T12:00:00.000Z'});
    expect(computeTotalFrames([{duration:3.4},{duration:2.3}])).toBe(171);
  });
});
