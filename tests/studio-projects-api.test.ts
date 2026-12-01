import { afterEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { PROJECT_ROOT } from '@/lib/studio/project-fs';
import { GET as index, POST as create } from '@/app/api/studio/projects/route';
import { GET as read, PUT as update, DELETE as remove } from '@/app/api/studio/projects/[slug]/route';

const owned:string[]=[];
afterEach(async()=>{await Promise.all(owned.splice(0).map(s=>rm(path.join(PROJECT_ROOT,s),{recursive:true,force:true})));});
const url=(path:string)=>'http://localhost:3000'+path;
const request=(path:string,method:string,body?:unknown)=>new NextRequest(url(path),{
  method,headers:{'content-type':'application/json'},
  ...(body===undefined?{}:{body:JSON.stringify(body)}),
});
const ctx=(slug:string)=>({params:Promise.resolve({slug})});

describe('Project REST API integration and localhost access',()=>{
  it('creates, lists, loads and updates one independent Studio project',async()=>{
    const label='API Film '+Math.random().toString(36).slice(2,8);
    const response=await create(request('/api/studio/projects','POST',{title:label}));
    expect(response.status).toBe(201);
    const made=(await response.json()).project;
    owned.push(made.slug);
    expect(made.title).toBe(label);
    const list=await index(request('/api/studio/projects','GET'));
    expect((await list.json()).projects.some((x:{slug:string})=>x.slug===made.slug)).toBe(true);
    const put=await update(request('/api/studio/projects/'+made.slug,'PUT',{
      revision:1,state:{script:'Narrated from disk.',title:label,activeTab:3}
    }),ctx(made.slug));
    expect(put.status).toBe(200);
    expect((await put.json()).project.revision).toBe(2);
    const loaded=await read(request('/api/studio/projects/'+made.slug,'GET'),ctx(made.slug));
    expect((await loaded.json()).project).toMatchObject({revision:2,script:'Narrated from disk.',activeTab:3});
    const stale=await update(request('/api/studio/projects/'+made.slug,'PUT',{
      revision:1,state:{script:'Should NOT be written'}
    }),ctx(made.slug));
    expect(stale.status).toBe(409);
    expect((await read(request('/api/studio/projects/'+made.slug,'GET'),ctx(made.slug))).status).toBe(200);
  });

  it('rejects invalid, missing and non-local project operations',async()=>{
    expect((await create(request('/api/studio/projects','POST',{title:''}))).status).toBe(400);
    const foreign=new NextRequest('https://another.example/api/studio/projects');
    expect((await index(foreign)).status).toBe(403);
    expect((await read(request('/api/studio/projects/../secret','GET'),ctx('../secret'))).status).toBe(400);
    expect((await read(request('/api/studio/projects/nothing-here','GET'),ctx('nothing-here'))).status).toBe(404);
  });

  it('deletes only the requested project folder',async()=>{
    const result=await create(request('/api/studio/projects','POST',{title:'Delete API '+Math.random().toString(36).slice(2,8)}));
    const p=(await result.json()).project;
    const deleted=await remove(request('/api/studio/projects/'+p.slug,'DELETE'),ctx(p.slug));
    expect(deleted.status).toBe(200);
    expect((await read(request('/api/studio/projects/'+p.slug,'GET'),ctx(p.slug))).status).toBe(404);
  });
});
