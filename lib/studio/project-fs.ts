import { copyFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

export const PROJECT_ROOT = path.resolve(process.cwd(), 'public', 'projects');
export const MAX_PROJECT_JSON_BYTES = 5 * 1024 * 1024;
export const MAX_PROJECTS = 250;

export interface StudioProject {
  slug: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
  activeTab: number;
  script: string;
  [key: string]: unknown;
}

export type StudioProjectSummary = Pick<StudioProject, 'slug'|'title'|'createdAt'|'updatedAt'|'revision'|'activeTab'> & { pipelineVersion?:number;
  sceneCount: number;
  assetCount: number;
};

const FOLDERS = ['transcript', 'assets', 'audio', 'direction', 'exports'] as const;
const ALLOWED_FIELDS = new Set([
  'title', 'activeTab', 'pipelineVersion', 'channelStyleId', 'script', 'scenes', 'assets', 'subtitleOverrides',
  'sfxLibrary', 'bgmUrl', 'bgmVolume', 'bgmStartTime', 'bgmEndTime', 'visualStyle', 'customStyle', 'batchSize',
  'subtitleSettings', 'subtitleAccentColor', 'exportResolution',
  'voice', 'voiceEngine', 'kokoroVoice', 'geminiVoiceModel', 'geminiVoiceName',
  'geminiVoiceStyle', 'directorJson', 'directionMode', 'assetPrompt', 'proPrompt', 'lastExport',
  'visionMatches', 'visionDirection', 'lastAppliedVision', 'directionReport',
  'voiceSampleUrl', 'geminiVoiceSampleUrl', 'voiceTestText', 'customBatchInput',
]);
const PROJECT_RE = /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/;
const tempName = (name: string) => name + '.' + randomBytes(6).toString('hex') + '.tmp';
export function validProjectSlug(slug: string) {
  return PROJECT_RE.test(slug) && !slug.includes('--');
}
export function safeProjectSlug(slug: string): string {
  if (!validProjectSlug(slug)) throw new ProjectStorageError('Invalid project ID.', 400);
  return slug;
}
export function slugFromTitle(title: string): string {
  const part = title.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'')
    .replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,46).replace(/-$/,'');
  return part || 'untitled-video';
}
export class ProjectStorageError extends Error {
  constructor(message: string, readonly status: number = 400) { super(message); }
}
const directory = (slug: string) => path.join(PROJECT_ROOT, safeProjectSlug(slug));
const jsonFile = (slug: string) => path.join(directory(slug), 'project.json');
const cleanText = (input: unknown, max: number) => typeof input === 'string' ? input.slice(0,max) : '';
const record = (v: unknown): v is Record<string,unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const keepFields = (data: unknown): Record<string,unknown> => {
  if (!record(data)) throw new ProjectStorageError('Project state must be a JSON object.');
  const chosen: Record<string,unknown> = {};
  for (const key of ALLOWED_FIELDS) if (Object.prototype.hasOwnProperty.call(data,key)) chosen[key] = data[key];
  if (JSON.stringify(chosen).length > MAX_PROJECT_JSON_BYTES) throw new ProjectStorageError('Project data exceeds 5 MB.',413);
  if (chosen.scenes !== undefined && (!Array.isArray(chosen.scenes) || chosen.scenes.length > 80)) throw new ProjectStorageError('Invalid scene list.');
  if (chosen.assets !== undefined && (!Array.isArray(chosen.assets) || chosen.assets.length > 1000)) throw new ProjectStorageError('Invalid asset list.');
  return chosen;
};

const locks = new Map<string,Promise<void>>();
async function exclusive<T>(slug: string, task: () => Promise<T>): Promise<T> {
  const previous = locks.get(slug) ?? Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>(resolve => { release=resolve; });
  const chained = previous.catch(()=>{}).then(()=>next);
  locks.set(slug,chained);
  await previous.catch(()=>{});
  try { return await task(); }
  finally {
    release();
    if (locks.get(slug) === chained) locks.delete(slug);
  }
}

async function atomicWrite(file: string, content: string) {
  const temp = tempName(file);
  await mkdir(path.dirname(file), {recursive:true});
  try { await writeFile(temp,content,'utf8'); await rename(temp,file); }
  finally { await rm(temp,{force:true}).catch(()=>{}); }
}
function baseProject(slug: string, title: string): StudioProject {
  const timestamp = new Date().toISOString();
  return {slug,title,createdAt:timestamp,updatedAt:timestamp,revision:1,
    activeTab:1,pipelineVersion:4,script:'',scenes:[],assets:[],sfxLibrary:[],bgmUrl:'',bgmVolume:0.22,
    visualStyle:'stickman',batchSize:20};
}
async function writeFiles(project: StudioProject) {
  const dir=directory(project.slug);
  // Move the sidecars into place FIRST; project.json is our final commit marker.
  await atomicWrite(path.join(dir,'transcript','script.txt'),project.script);
  const rawJson=cleanText(project.directorJson,300000);
  let json: unknown;
  try { json=rawJson ? JSON.parse(rawJson) : {}; }
  catch { json={unparsedDirection:rawJson}; }
  await atomicWrite(path.join(dir,'direction','direction.json'),JSON.stringify(json,null,2)+'\n');
  await atomicWrite(path.join(dir,'direction','asset-prompt.txt'),cleanText(project.assetPrompt,350000));
  await atomicWrite(path.join(dir,'direction','direction-prompt.txt'),cleanText(project.proPrompt,350000));
  await atomicWrite(jsonFile(project.slug),JSON.stringify(project,null,2)+'\n');
}
export async function listProjects(): Promise<StudioProjectSummary[]> {
  await mkdir(PROJECT_ROOT,{recursive:true});
  const folders=await readdir(PROJECT_ROOT,{withFileTypes:true});
  const found: StudioProjectSummary[]=[];
  for (const item of folders) {
    if (!item.isDirectory() || !validProjectSlug(item.name)) continue;
    try {
      const p=await readProject(item.name);
      found.push({
        slug:p.slug,title:p.title,createdAt:p.createdAt,updatedAt:p.updatedAt,
        revision:p.revision,activeTab:p.activeTab,pipelineVersion:typeof p.pipelineVersion==='number'?p.pipelineVersion:undefined,
        sceneCount:Array.isArray(p.scenes)?p.scenes.length:0,
        assetCount:Array.isArray(p.assets)?p.assets.length:0,
      });
    } catch { /* damaged/incomplete folders are not shown as projects */ }
  }
  return found.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)).slice(0,MAX_PROJECTS);
}
export async function readProject(slug: string): Promise<StudioProject> {
  safeProjectSlug(slug);
  try {
    const src=await readFile(jsonFile(slug),'utf8');
    if (Buffer.byteLength(src)>MAX_PROJECT_JSON_BYTES) throw new ProjectStorageError('Project exceeds 5 MB.',413);
    const data: unknown=JSON.parse(src);
    if (!record(data) || data.slug !== slug || typeof data.title !== 'string' ||
        !Number.isSafeInteger(data.revision) || (data.revision as number)<1) throw new Error('Invalid project JSON');
    return data as StudioProject;
  } catch (err) {
    if (err instanceof ProjectStorageError) throw err;
    if (record(err) && err.code==='ENOENT') throw new ProjectStorageError('Project not found.',404);
    throw new ProjectStorageError('Project data could not be read.',500);
  }
}
export async function createProject(titleInput: string, initial?: unknown): Promise<StudioProject> {
  const title=titleInput.trim().slice(0,150) || 'Untitled video';
  if ((await listProjects()).length >= MAX_PROJECTS) throw new ProjectStorageError('Project limit reached.',409);
  const seed=slugFromTitle(title);
  for (let attempts=0; attempts<10; attempts++) {
    const slug=seed+'-'+randomBytes(3).toString('hex');
    if (!validProjectSlug(slug)) continue;
    try { await mkdir(directory(slug)); }
    catch (err) {
      if (record(err) && err.code==='EEXIST') continue;
      throw err;
    }
    try {
      await Promise.all(FOLDERS.map(name=>mkdir(path.join(directory(slug),name),{recursive:true})));
      const initialState=initial===undefined?{}:keepFields(initial);
      const previousStage=initial===undefined ? 1 : initialState.activeTab;
      const migratedStage=initial===undefined?1:initialState.pipelineVersion===4
        ? validTab(previousStage)
        : Number(previousStage)>=6?4:Number(previousStage)>=3?3:Number(previousStage)===2?2:1;
      let state={...baseProject(slug,title),...initialState,slug,title,revision:1,pipelineVersion:4};
      state={...state,script:cleanText(state.script,50000),activeTab:validTab(migratedStage)};
      const migrated=await adoptReferencedMedia(slug,state);
      await writeFiles(migrated);
      return migrated;
    } catch (err) {
      await rm(directory(slug),{recursive:true,force:true}).catch(()=>{});
      throw err;
    }
  }
  throw new ProjectStorageError('Could not reserve a unique project folder.',409);
}
const validTab=(v: unknown) => Number.isInteger(v) && Number(v)>=1 && Number(v)<=4?Number(v):1;

/** Move legacy shared URLs into this project's copy. No user-controlled
 * absolute paths, symlinks or arbitrary remote URLs may be imported. */
export async function adoptMedia(slug: string, url: string, kind?: 'assets'|'audio'|'exports', desiredFilename?: string) {
  if (desiredFilename && (!/^scene-\d{2,3}-(?:kokoro|gemini|edge)\.(?:wav|mp3)$/.test(desiredFilename) || kind !== 'audio'))
    throw new ProjectStorageError('Invalid scene audio filename.');
  safeProjectSlug(slug);
  if (typeof url!=='string') throw new ProjectStorageError('Invalid media URL.');
  const ownPrefix='/projects/'+slug+'/';
  if (url.startsWith(ownPrefix)) {
    const rest=url.slice(ownPrefix.length);
    if (!/^(?:assets|audio|exports)\/[a-zA-Z0-9_.-]+$/.test(rest)) throw new ProjectStorageError('Invalid project media path.');
    const group=rest.split('/')[0];
    if (kind && group !== kind) throw new ProjectStorageError('Wrong media destination.');
    try { await stat(path.join(directory(slug),rest)); }
    catch { throw new ProjectStorageError('Referenced project media is missing.',404); }
    return {url,filename:path.basename(rest),type:group};
  }
  const parts=/^\/uploads\/(image|audio|output|video)\/([a-zA-Z0-9_.-]{1,200})$/.exec(url);
  if (!parts || parts[2]==='.' || parts[2]==='..') throw new ProjectStorageError('Only locally uploaded or generated media can be imported.',400);
  const dest=parts[1]==='image'?'assets':parts[1]==='output'?'exports':parts[1]==='audio'?'audio':'assets';
  if (kind && kind!==dest) throw new ProjectStorageError('Media type does not match target folder.');
  const source=path.join(process.cwd(),'public','uploads',parts[1],parts[2]);
  if (desiredFilename && path.extname(desiredFilename).toLowerCase() !== path.extname(parts[2]).toLowerCase())
    throw new ProjectStorageError('Audio file extension mismatch.');
  const filename=desiredFilename ?? (dest==='exports'?'final_'+slug+'.mp4':parts[2]);
  const target=path.join(directory(slug),dest,filename);
  await mkdir(path.dirname(target),{recursive:true});
  try {
    const st=await stat(source);
    if (!st.isFile()) throw new Error('Not a media file');
    await copyFile(source,target);
  } catch {
    throw new ProjectStorageError('Source media is missing or cannot be imported.',404);
  }
  return {url:ownPrefix+dest+'/'+filename,filename,type:dest};
}
async function adoptReferencedMedia(slug: string, data: StudioProject): Promise<StudioProject> {
  const clones: Record<string,string> = {};
  const replace = async (v: unknown): Promise<unknown> => {
    if (typeof v === 'string') {
      // Never silently reference another project's stored media; each
      // project must own its assets, narration and outputs.
      if (v.startsWith('/projects/') && !v.startsWith('/projects/'+slug+'/'))
        throw new ProjectStorageError('Cross-project media URLs must be re-imported instead of linked.',400);
      if (!v.startsWith('/uploads/')) return v;
      if (!clones[v]) clones[v]=(await adoptMedia(slug,v)).url;
      return clones[v];
    }
    if (Array.isArray(v)) return Promise.all(v.map(replace));
    if (!record(v)) return v;
    const result:Record<string,unknown>={};
    for (const [key,val] of Object.entries(v)) result[key]=await replace(val);
    return result;
  };
  return await replace(data) as StudioProject;
}
export async function updateProject(slug:string, revision: number, state:unknown):Promise<StudioProject> {
  safeProjectSlug(slug);
  if (!Number.isSafeInteger(revision) || revision<1) throw new ProjectStorageError('Valid revision required.',400);
  return exclusive(slug,async()=>{
    const before=await readProject(slug);
    if (revision !== before.revision) throw new ProjectStorageError('Project changed in another tab. Reload to avoid overwriting newer changes.',409);
    const fields=keepFields(state);
    const next:StudioProject={
      ...before,...fields,slug,createdAt:before.createdAt,revision:revision+1,
      title:cleanText(fields.title??before.title,150).trim() || 'Untitled video',
      script:cleanText(fields.script??before.script,50000),
      updatedAt:new Date().toISOString(),
      activeTab:validTab(fields.activeTab??before.activeTab),
      pipelineVersion:fields.pipelineVersion===4?4:before.pipelineVersion===4?4:undefined,
    };
    const adopted=await adoptReferencedMedia(slug,next);
    await writeFiles(adopted);
    return adopted;
  });
}
export async function deleteProject(slug:string) {
  safeProjectSlug(slug);
  return exclusive(slug,async()=>{
    await readProject(slug);
    await rm(directory(slug),{recursive:true,force:true});
  });
}
