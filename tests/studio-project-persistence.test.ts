import { describe, expect, it, vi } from 'vitest';
import { createProjectSaveQueue } from '@/lib/studio/project-persistence';

describe('Rebuild 1.5 — browser disk save queue and revision conflict guard',()=>{
  it('serializes autosaves so a late response cannot overwrite newer state',async()=>{
    const calls:number[]=[];
    let currentRevision=1;
    const request=vi.fn(async(_url:unknown,init:RequestInit)=>{
      const body=JSON.parse(String(init.body));
      calls.push(body.revision);
      await Promise.resolve();
      if(body.revision!==currentRevision)
        return new Response(JSON.stringify({error:'Version conflict'}),{status:409});
      currentRevision++;
      return new Response(JSON.stringify({project:{revision:currentRevision}}),{status:200});
    }) as typeof fetch;
    const queue=createProjectSaveQueue('video-abcdef',1,request);
    await Promise.all([queue.save({script:'One'}),queue.save({script:'Two'}),queue.save({script:'Three'})]);
    expect(calls).toEqual([1,2,3]);
    expect(queue.getRevision()).toBe(4);
    expect(queue.isBlocked()).toBe(false);
  });
  it('blocks additional writes after another tab advances the project revision',async()=>{
    const request=vi.fn(async()=>new Response(JSON.stringify({error:'Newer revision'}),{status:409})) as unknown as typeof fetch;
    const queue=createProjectSaveQueue('video-abcdef',1,request);
    await expect(queue.save({script:'Too late'})).rejects.toThrow('Newer revision');
    expect(queue.isBlocked()).toBe(true);
    await expect(queue.save({script:'Still stale'})).rejects.toThrow(/Reload before editing/);
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('encodes slug safely and passes the expected revision in the request',async()=>{
    const request=vi.fn(async()=>new Response(JSON.stringify({project:{revision:7}}),{status:200})) as unknown as typeof fetch;
    const queue=createProjectSaveQueue('film-one',6,request);
    await queue.save({title:'One'});
    expect(request).toHaveBeenCalledWith('/api/studio/projects/film-one',expect.objectContaining({
      method:'PUT',body:JSON.stringify({revision:6,state:{title:'One'}}),
    }));
  });
});
