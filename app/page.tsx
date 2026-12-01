'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { STUDIO_STORAGE_KEY } from '@/lib/studio/editor-bridge';
import { GeminiKeyVaultPanel } from '@/components/studio/GeminiKeyVaultPanel';

interface ProjectSummary {
  slug:string; title:string; createdAt:string; updatedAt:string; revision:number;
  activeTab:number; pipelineVersion?:number; sceneCount:number; assetCount:number;
}

export default function ProjectHub() {
  const router=useRouter();
  const [projects,setProjects]=useState<ProjectSummary[]>([]);
  const [title,setTitle]=useState('');
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [legacyDraft,setLegacyDraft]=useState(false);

  const refresh=useCallback(async()=>{
    const response=await fetch('/api/studio/projects',{cache:'no-store'});
    const body=await response.json().catch(()=>({}));
    if (!response.ok) throw new Error(body.error||'Cannot load project library.');
    setProjects(Array.isArray(body.projects)?body.projects:[]);
  },[]);
  useEffect(()=>{
    let live=true;
    // Defer the browser-only lookup to a continuation so it never triggers
    // a cascading synchronous state update during an effect render.
    void Promise.resolve().then(()=>{
      if(!live)return;
      try {setLegacyDraft(Boolean(window.localStorage.getItem(STUDIO_STORAGE_KEY)));}
      catch { /* private window */ }
    });
    void refresh().catch(err=>{if(live)setError(err instanceof Error?err.message:String(err));})
      .finally(()=>{if(live)setLoading(false);});
    return()=>{live=false;};
  },[refresh]);

  const create=async(importLegacy=false)=>{
    if(busy)return;
    setBusy(true);setError('');
    try {
      let initialState:unknown;
      let projectTitle=title.trim()||'Untitled Video';
      if(importLegacy) {
        const raw=window.localStorage.getItem(STUDIO_STORAGE_KEY);
        if (!raw) throw new Error('No legacy draft was found.');
        initialState=JSON.parse(raw);
        const candidate=initialState as {title?:unknown};
        projectTitle=typeof candidate.title==='string'?candidate.title:projectTitle;
      }
      const response=await fetch('/api/studio/projects',{
        method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify({title:projectTitle,initialState}),
      });
      const payload=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(payload.error||'Project could not be created.');
      if(importLegacy) {
        // Delete only after the server confirms successful migration.
        window.localStorage.removeItem(STUDIO_STORAGE_KEY);
        setLegacyDraft(false);
      }
      router.push('/studio?project='+encodeURIComponent(payload.project.slug));
    }catch(err){setError(err instanceof Error?err.message:String(err));}
    finally{setBusy(false);}
  };
  const remove=async(item:ProjectSummary)=>{
    if(busy||!window.confirm('Permanently delete "'+item.title+'" and its entire on-disk project folder, including assets, audio and exports? This cannot be undone.'))return;
    setBusy(true);setError('');
    try {
      const result=await fetch('/api/studio/projects/'+encodeURIComponent(item.slug),{method:'DELETE'});
      const body=await result.json().catch(()=>({}));
      if(!result.ok)throw new Error(body.error||'Project deletion failed.');
      await refresh();
    }catch(err){setError(err instanceof Error?err.message:String(err));}
    finally{setBusy(false);}
  };
  const prettyDate=(value:string)=>{
    const d=new Date(value);
    return Number.isFinite(d.valueOf())?d.toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'}):'Unknown';
  };

  return <main className="studio-ui min-h-screen px-4 pb-24 text-slate-100 sm:px-6">
    <header className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-4 border-b border-white/10 py-6">
      <div className="flex items-center gap-3">
        <span className="grid size-11 place-items-center rounded-xl border border-indigo-400/40 bg-indigo-500/20 text-xl font-black text-indigo-100">S</span>
        <div>
          <div className="text-base font-bold tracking-tight text-white">Studio</div>
          <div className="text-[11px] uppercase tracking-[0.14em] text-slate-400">Project Library</div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3"><Link href="/voiceover" className="rounded-full border border-violet-400/30 bg-violet-500/10 px-4 py-2 text-xs font-semibold text-violet-200 hover:bg-violet-500/20">Open Voiceover →</Link><span className="liquid-glass-card rounded-full px-4 py-2 text-xs text-slate-300">Private · On-device projects · No account required</span></div>
    </header>
    <div className="mx-auto max-w-[1400px] pt-10">
      <div className="mb-8 rounded-2xl border border-amber-400/25 bg-amber-500/[0.06] p-4 sm:p-5">
        <p className="text-sm font-semibold text-amber-200">Video Studio is currently deprioritized</p>
        <p className="mt-1 text-sm leading-relaxed text-slate-300">To keep Abekyo lightweight and focused on voiceover generation, the video-production workspace is not part of the active workflow right now. It has not been deleted. Your Gemini API Key Vault and existing project data remain available here.</p>
        <Link href="/voiceover" className="mt-3 inline-flex rounded-lg border border-violet-400/30 bg-violet-500/10 px-3 py-2 text-xs font-semibold text-violet-200 hover:bg-violet-500/20">Open Voiceover Generator →</Link>
      </div>
      <div className="mb-9 flex flex-wrap items-end justify-between gap-5">
        <div>
          <div className="mb-3 inline-flex rounded-full border border-indigo-400/25 bg-indigo-500/10 px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-indigo-200">Your production workspace</div>
          <h1 className="text-3xl font-bold tracking-tight text-white sm:text-5xl">Every video. One studio.</h1>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-slate-400">Create and manage independent film projects. Each has its own editable timeline, script, assets, generated voices, and MP4 exports saved to disk.</p>
        </div>
        <p className="text-sm text-slate-400">{projects.length} project{projects.length!==1?'s':''} in your library</p>
      </div>

      <div className="mb-9">
        <GeminiKeyVaultPanel onError={setError} />
      </div>

      <div className="liquid-glass-panel mb-9 p-5 sm:p-7">
        <h2 className="text-lg font-semibold text-white">Start a new production</h2>
        <p className="mb-4 mt-1 text-sm text-slate-400">Choose a title now; you can rename it later without breaking its project folder.</p>
        <form className="flex flex-col gap-3 sm:flex-row" onSubmit={e=>{e.preventDefault();void create();}}>
          <label className="sr-only" htmlFor="new-project-title">New project title</label>
          <input id="new-project-title" className="studio-step-input min-w-0 flex-1 px-4 py-3" value={title}
            maxLength={150} onChange={e=>setTitle(e.target.value)} placeholder="My next documentary…" />
          <button type="submit" disabled={busy} className="liquid-btn-primary px-7 py-3 text-sm">+ Create Project</button>
        </form>
        {legacyDraft && <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/25 bg-amber-500/[0.06] p-4">
          <div>
            <strong className="text-sm text-amber-200">Previous single-project draft found</strong>
            <p className="mt-1 text-xs text-slate-400">Import its script, scenes and local media into an isolated project folder. This will not overwrite other projects.</p>
          </div>
          <button type="button" disabled={busy} onClick={()=>void create(true)}
            className="rounded-xl border border-amber-400/35 px-4 py-2.5 text-sm font-semibold text-amber-100 hover:bg-amber-500/10">
            Import Legacy Draft
          </button>
        </div>}
      </div>
      {error && <p role="alert" className="mb-5 rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200">{error}</p>}
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-white">Recent projects</h2>
        <button type="button" disabled={busy||loading} onClick={()=>void refresh().catch(err=>setError(String(err)))}
          className="rounded-lg border border-white/15 px-3 py-2 text-xs text-slate-300 hover:bg-white/10">Refresh</button>
      </div>
      {loading ? <p role="status" className="text-sm text-slate-400">Loading projects from disk…</p> :
        projects.length===0 ? <div className="liquid-glass-card p-10 text-center">
          <span aria-hidden="true" className="mb-4 block text-4xl">◫</span>
          <p className="text-lg font-medium text-slate-100">Your first project starts here.</p>
          <p className="mt-2 text-sm text-slate-400">Create a project above to begin the four-stage production pipeline.</p>
        </div> : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {projects.map(project=><article key={project.slug} className="liquid-glass-card flex min-h-[205px] flex-col p-5 sm:p-6">
            <div className="mb-5 flex items-start justify-between gap-4">
              <span className="rounded-xl border border-indigo-400/25 bg-indigo-500/10 px-3 py-2 text-xs font-semibold text-indigo-200">VIDEO PROJECT</span>
              <span className="text-xs text-slate-500">{prettyDate(project.updatedAt)}</span>
            </div>
            <h3 className="truncate text-lg font-semibold text-white" title={project.title}>{project.title}</h3>
            <p className="mt-2 truncate font-mono text-xs text-slate-500">{project.slug}</p>
            <div className="mb-6 mt-4 flex flex-wrap gap-2 text-xs text-slate-300">
              <span className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5">{project.sceneCount} scenes</span>
              <span className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5">{project.assetCount} assets</span>
              <span className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5">Stage {project.pipelineVersion===4?Math.min(4,Math.max(1,project.activeTab)):(project.activeTab>=6?4:project.activeTab>=3?3:project.activeTab)}/4</span>
            </div>
            <div className="mt-auto flex items-center justify-between gap-3">
              <Link href={'/studio?project='+encodeURIComponent(project.slug)}
                className="liquid-btn-primary inline-flex px-5 py-2.5 text-sm">Open Project →</Link>
              <button type="button" disabled={busy} onClick={()=>void remove(project)}
                className="rounded-lg border border-rose-400/20 px-3 py-2.5 text-xs font-medium text-rose-300 hover:bg-rose-500/10">Delete</button>
            </div>
          </article>)}
        </div>}
    </div>
  </main>;
}
