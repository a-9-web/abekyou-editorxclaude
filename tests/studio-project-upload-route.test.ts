import { afterEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { randomBytes } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { createProject, PROJECT_ROOT } from '@/lib/studio/project-fs';
import { POST } from '@/app/api/upload/route';

const owned:string[]=[];
afterEach(async () => {
  for(const slug of owned.splice(0)) await rm(path.join(PROJECT_ROOT,slug),{recursive:true,force:true});
});
const png=(name='visual.png') => new File([
  new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0,0,0,0,0,0,0,0]),
],name,{type:'image/png'});

async function send(slug:string,kind:'assets'|'audio') {
  const form=new FormData();
  form.append('file',png());
  form.append('projectSlug',slug);
  form.append('projectKind',kind);
  return POST(new NextRequest('http://localhost/api/upload',{method:'POST',body:form}));
}

describe('Isolated media upload integration (real project disk)',()=>{
  it('writes images directly under an existing project and returns a correct project URL',async()=>{
    const project=await createProject('Upload isolated '+randomBytes(4).toString('hex'));
    owned.push(project.slug);
    const response=await send(project.slug,'assets');
    expect(response.status).toBe(200);
    const result=await response.json();
    expect(result.url).toMatch(new RegExp('^/projects/'+project.slug+'/assets/'));
    const onDisk=path.join(PROJECT_ROOT,project.slug,'assets',result.filename);
    const bytes=await readFile(onDisk);
    expect(bytes.subarray(0,8)).toEqual(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]));
  });
  it('rejects mismatched media types before writing anything to the target folder',async()=>{
    const project=await createProject('Upload wrong category '+randomBytes(4).toString('hex'));
    owned.push(project.slug);
    const response=await send(project.slug,'audio');
    expect(response.status).toBe(415);
    const {readdir}=await import('node:fs/promises');
    expect(await readdir(path.join(PROJECT_ROOT,project.slug,'audio'))).toEqual([]);
  });
  it('refuses slugs with traversal or nonexistent projects',async()=>{
    expect((await send('../etc','assets')).status).toBe(400);
    expect((await send('missing-project-unique-123abc','assets')).status).toBe(404);
  });
});
