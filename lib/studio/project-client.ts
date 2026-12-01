import { uploadFile } from '@/lib/utils/uploadFile';

export interface ImportedProjectMedia { url:string; filename:string; type:string; }
export async function adoptProjectMedia(
  slug:string, url:string, kind:'assets'|'audio'|'exports', filename?:string,
):Promise<ImportedProjectMedia>{
  if(!slug)throw new Error('Open a saved project before importing media.');
  const response=await fetch('/api/studio/projects/'+encodeURIComponent(slug)+'/media',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({url,kind,filename}),
  });
  const body=await response.json().catch(()=>({}));
  if(!response.ok||!body.url)throw new Error(body.error||'Could not save media in the project folder.');
  return body as ImportedProjectMedia;
}
export async function uploadProjectMedia(
  slug:string, file:File, kind:'assets'|'audio',
):Promise<ImportedProjectMedia>{
  // Images/audio are written directly to the owning project, avoiding
  // leftover staging copies under the flat public/uploads/ directories.
  const uploaded=await uploadFile(file,'Upload failed',{projectSlug:slug,projectKind:kind});
  // Retain the server's MIME classification check for the requested group.
  if ((kind==='audio' && uploaded.type!=='audio') ||
      (kind==='assets' && !['image','video'].includes(uploaded.type??''))) {
    throw new Error('The uploaded file type does not match the requested project media folder.');
  }
  return { url:uploaded.url, filename:uploaded.filename??file.name, type:kind };
}
