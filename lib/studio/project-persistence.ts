/**
 * Serial saves prevent rapid editing from persisting old React snapshots last.
 * A stale concurrent tab gets HTTP 409 and cannot silently overwrite changes.
 */
export function createProjectSaveQueue(
  slug:string, initialRevision:number,
  request:typeof fetch=fetch,
) {
  let revision=initialRevision;
  let queue:Promise<void>=Promise.resolve();
  let blocked=false;
  async function write(state:Record<string,unknown>) {
    if(blocked)throw new Error('This project has a version conflict. Reload before editing further.');
    const response=await request('/api/studio/projects/'+encodeURIComponent(slug),{
      method:'PUT',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({revision,state}),
    });
    const body=await response.json().catch(()=>({}));
    if(!response.ok || !Number.isSafeInteger(body.project?.revision)) {
      if(response.status===409)blocked=true;
      throw new Error(body.error||'Could not save this project to disk.');
    }
    revision=body.project.revision;
  }
  return {
    save(state:Record<string,unknown>):Promise<void>{
      const op=queue.catch(()=>{}).then(()=>write(state));
      queue=op;
      return op;
    },
    settle():Promise<void>{return queue;},
    getRevision(){return revision;},
    isBlocked(){return blocked;},
  };
}
