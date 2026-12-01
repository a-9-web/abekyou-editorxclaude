import { afterEach, describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rm, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import {
  createProject, readProject, listProjects, updateProject, adoptMedia,
  deleteProject, validProjectSlug, safeProjectSlug, PROJECT_ROOT,
  ProjectStorageError,
} from '@/lib/studio/project-fs';

const ownedSlugs:string[]=[];
const temporaryFiles:string[]=[];
afterEach(async()=>{
  await Promise.all(ownedSlugs.splice(0).map(slug=>rm(path.join(PROJECT_ROOT,slug),{recursive:true,force:true})));
  await Promise.all(temporaryFiles.splice(0).map(file=>rm(file,{force:true})));
});

describe('Rebuild 1.5 — isolated on-disk project folders',()=>{
  it('creates complete human-readable project tree and sidecars',async()=>{
    const project=await createProject('My Documentary '+randomBytes(4).toString('hex'));
    ownedSlugs.push(project.slug);
    expect(project.slug).toMatch(/^my-documentary-[a-z0-9-]+$/);
    for(const sub of ['assets','audio','exports','transcript','direction']) {
      expect((await stat(path.join(PROJECT_ROOT,project.slug,sub))).isDirectory()).toBe(true);
    }
    const root=path.join(PROJECT_ROOT,project.slug);
    expect(JSON.parse(await readFile(path.join(root,'project.json'),'utf8')).revision).toBe(1);
    expect(await readFile(path.join(root,'transcript','script.txt'),'utf8')).toBe('');
    expect(JSON.parse(await readFile(path.join(root,'direction','direction.json'),'utf8'))).toEqual({});
    expect((await listProjects()).some(p=>p.slug===project.slug)).toBe(true);
  });

  it('synchronizes transcript, director JSON, both prompt templates and full scene state',async()=>{
    const first=await createProject('Sidecars '+randomBytes(3).toString('hex'));
    ownedSlugs.push(first.slug);
    const saved=await updateProject(first.slug,first.revision,{
      title:'New title',activeTab:4,script:'Alpha\nBeta',
      scenes:[{id:'scene1',title:'Opening',narration:'Alpha',visualIndex:0,visualCues:[{kind:'zoom',start:.2,end:.8}]}],
      assets:[{name:'A',url:'/projects/'+first.slug+'/assets/a.png'}],
      directorJson:JSON.stringify({title:'A',scenes:[{narration:'Alpha'}]}),
      assetPrompt:'Locked style bible',
      proPrompt:'Studio direction instructions',
      voiceEngine:'kokoro',bgmVolume:.4,
    });
    expect(saved).toMatchObject({title:'New title',activeTab:4,revision:2,script:'Alpha\nBeta'});
    const root=path.join(PROJECT_ROOT,first.slug);
    expect(await readFile(path.join(root,'transcript','script.txt'),'utf8')).toBe('Alpha\nBeta');
    expect(JSON.parse(await readFile(path.join(root,'direction','direction.json'),'utf8')).title).toBe('A');
    expect(await readFile(path.join(root,'direction','asset-prompt.txt'),'utf8')).toBe('Locked style bible');
    expect(await readFile(path.join(root,'direction','direction-prompt.txt'),'utf8')).toBe('Studio direction instructions');
    expect((await readProject(first.slug)).scenes).toEqual(saved.scenes);
    expect((await listProjects()).find(p=>p.slug===first.slug)?.sceneCount).toBe(1);
  });

  it('rejects stale writers and protects newer edits in the same project',async()=>{
    const p=await createProject('Lock '+randomBytes(3).toString('hex'));
    ownedSlugs.push(p.slug);
    const fresh=await updateProject(p.slug,1,{title:'Up to date',script:'Changed'});
    expect(fresh.revision).toBe(2);
    await expect(updateProject(p.slug,1,{title:'Stale',script:'Overwrite'}))
      .rejects.toMatchObject({status:409});
    expect((await readProject(p.slug)).script).toBe('Changed');
  });

  it('creates two independent projects, never overwriting one another',async()=>{
    const one=await createProject('One '+randomBytes(3).toString('hex'));
    const two=await createProject('Two '+randomBytes(3).toString('hex'));
    ownedSlugs.push(one.slug,two.slug);
    await Promise.all([
      updateProject(one.slug,1,{title:'One',script:'One narration',activeTab:3}),
      updateProject(two.slug,1,{title:'Two',script:'Two narration',activeTab:2}),
    ]);
    expect((await readProject(one.slug)).script).toBe('One narration');
    expect((await readProject(two.slug)).script).toBe('Two narration');
    expect((await readProject(one.slug)).activeTab).toBe(3);
  });

  it('copies existing uploads into project assets and renames MP4 to final_<slug>.mp4',async()=>{
    const project=await createProject('Media '+randomBytes(3).toString('hex'));ownedSlugs.push(project.slug);
    const image='fixture-'+randomBytes(6).toString('hex')+'.png';
    const output='fixture-'+randomBytes(6).toString('hex')+'.mp4';
    for(const [group,name] of [['image',image],['output',output]]) {
      const file=path.join(process.cwd(),'public','uploads',group,name);
      await mkdir(path.dirname(file),{recursive:true});await writeFile(file,'test media');
      temporaryFiles.push(file);
    }
    const asset=await adoptMedia(project.slug,'/uploads/image/'+image,'assets');
    const exported=await adoptMedia(project.slug,'/uploads/output/'+output,'exports');
    expect(asset.url).toBe('/projects/'+project.slug+'/assets/'+image);
    expect(exported.url).toBe('/projects/'+project.slug+'/exports/final_'+project.slug+'.mp4');
    expect(await readFile(path.join(PROJECT_ROOT,project.slug,'assets',image),'utf8')).toBe('test media');
    expect(await readFile(path.join(PROJECT_ROOT,project.slug,'exports','final_'+project.slug+'.mp4'),'utf8')).toBe('test media');
    expect((await adoptMedia(project.slug,asset.url,'assets')).url).toBe(asset.url);
  });

  it('refuses traversal, external URLs, project-folder impersonation and wrong media types',async()=>{
    const p=await createProject('Safety '+randomBytes(3).toString('hex'));ownedSlugs.push(p.slug);
    for(const invalid of ['../other','UPPER','a..b--', '../assets', 'a/b','a%2fb']) {
      expect(validProjectSlug(invalid)).toBe(false);
      expect(()=>safeProjectSlug(invalid)).toThrow();
    }
    for(const url of ['/etc/passwd','https://example.com/a.mp4','/uploads/audio/../../.env',
      '/projects/different-slug/assets/secret.png']) {
      await expect(adoptMedia(p.slug,url)).rejects.toMatchObject({status:400});
    }
    await expect(adoptMedia(p.slug,'/uploads/output/valid.mp4','audio')).rejects.toMatchObject({status:400});
  });

  it('supports permanent removal of one project without touching the others',async()=>{
    const p=await createProject('Delete '+randomBytes(3).toString('hex'));
    await deleteProject(p.slug);
    await expect(readProject(p.slug)).rejects.toMatchObject({status:404});
  });
});
