import { uploadFile } from '@/lib/utils/uploadFile';

export interface ImportedProjectMedia { url:string; filename:string; type:string; }
export async function adoptProjectMedia(
  slug:string, url:string, kind:'assets'|'audio'|'exports',
):Promise<ImportedProjectMedia>{
  if(!slug)throw new Error('Open a saved project before importing media.');
  const response=await fetch('/api/studio/projects/'+encodeURIComponent(slug)+'/media',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({url,kind}),
  });
  const body=await response.json().catch(()=>({}));
  if(!response.ok||!body.url)throw new Error(body.error||'Could not save media in the project folder.');
  return body as ImportedProjectMedia;
}
export async function uploadProjectMedia(
  slug:string, file:File, kind:'assets'|'audio',
):Promise<ImportedProjectMedia>{
  const uploaded=await uploadFile(file);
  return adoptProjectMedia(slug,uploaded.url,kind);
}
