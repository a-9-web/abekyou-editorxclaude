import { afterEach,describe,expect,it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { readFile,rm } from 'node:fs/promises';
import path from 'node:path';
import { createProject,readProject,updateProject,PROJECT_ROOT } from '@/lib/studio/project-fs';
import { studioExportRecord } from '@/lib/studio/export-target';
const slugs:string[]=[];
afterEach(async()=>{for(const slug of slugs.splice(0)) await rm(path.join(PROJECT_ROOT,slug),{recursive:true,force:true});});
describe('Studio MP4 export manifest persistence',()=>{
  it('saves resolution and timestamp without replacing scenes or another project',async()=>{
    const a=await createProject('Export metadata '+randomBytes(4).toString('hex'));
    const b=await createProject('Unrelated video '+randomBytes(4).toString('hex'));
    slugs.push(a.slug,b.slug);
    const first=await updateProject(a.slug,a.revision,{title:'My project',script:'A project script'});
    const record=studioExportRecord(a.slug,'1080p','2026-10-16T14:00:00.000Z');
    const updated=await updateProject(a.slug,first.revision,{lastExport:record});
    expect(updated.lastExport).toEqual(record);
    const persisted=JSON.parse(await readFile(path.join(PROJECT_ROOT,a.slug,'project.json'),'utf8'));
    expect(persisted.lastExport).toEqual(record);
    expect(persisted.script).toBe('A project script');
    expect((await readProject(b.slug)).lastExport).toBeUndefined();
  });
});
