'use client';

import {useCallback,useEffect,useState} from 'react';

interface VaultKey {
  id:string;label:string;maskedKey:string;status:'active'|'cooldown'|'invalid';
  cooldownUntil?:number;totalCalls:number;lastUsedAt?:number;createdAt:number;
}

/** Never show or store complete keys in client state after successful submission. */
export function GeminiKeyVaultPanel({onError}:{onError:(message:string)=>void}){
  const [keys,setKeys]=useState<VaultKey[]>([]);
  const [secret,setSecret]=useState('');
  const [label,setLabel]=useState('');
  const [busy,setBusy]=useState(false);
  const [loading,setLoading]=useState(true);
  const [message,setMessage]=useState('');
  const [deleteId,setDeleteId]=useState<string|null>(null);
  const load=useCallback(async()=>{
    const response=await fetch('/api/studio/gemini-keys',{cache:'no-store'});
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(String(data.error||'Could not load vault.'));
    setKeys(Array.isArray(data.keys)?data.keys:[]);
  },[]);
  useEffect(()=>{
    let mounted=true;
    void fetch('/api/studio/gemini-keys',{cache:'no-store'})
      .then(async response=>{
        const data=await response.json().catch(()=>({}));
        if(!response.ok)throw new Error(String(data.error||'Could not load vault.'));
        if(mounted)setKeys(Array.isArray(data.keys)?data.keys:[]);
      })
      .catch(err=>{if(mounted)onError(err instanceof Error?err.message:String(err));})
      .finally(()=>{if(mounted)setLoading(false);});
    return ()=>{mounted=false;};
  },[onError]);
  const action=async(method:'POST'|'PATCH'|'DELETE',data:Record<string,string>)=>{
    if(busy)return;
    setBusy(true);setMessage('');onError('');
    try{
      const response=await fetch('/api/studio/gemini-keys',{
        method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data),
      });
      const payload=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(String(payload.error||'Gemini key operation failed.'));
      if(method==='POST'){setSecret('');setLabel('');}
      setDeleteId(null);
      await load();
      setMessage(method==='POST'?'Key saved privately. No restart required.':method==='PATCH'?'Key status updated.':'Key deleted.');
    }catch(err){onError(err instanceof Error?err.message:String(err));}
    finally{setBusy(false);}
  };
  return <section aria-label="Gemini Multi-Key Vault" className="liquid-glass-card space-y-4 border border-indigo-400/25 p-4 sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h3 className="text-base font-semibold text-white">Gemini Multi-Key Vault</h3>
        <p className="mt-1 text-xs leading-relaxed text-slate-400">Manage local API credentials without restarting Studio. The server distributes work across eligible keys and respects per-key cooldowns and provider rate limits.</p>
      </div>
      <button type="button" disabled={busy||loading} onClick={()=>void load().catch(e=>onError(String(e)))}
        className="rounded-lg border border-white/20 px-3 py-2 text-xs text-indigo-200">Refresh status</button>
    </div>
    <form onSubmit={e=>{e.preventDefault();void action('POST',{key:secret,label});}} className="grid gap-3 sm:grid-cols-[minmax(130px,1fr)_minmax(150px,1.4fr)_auto] sm:items-end">
      <label className="text-xs text-slate-300">Account label
        <input aria-label="Gemini key label" value={label} maxLength={80} onChange={e=>setLabel(e.target.value)}
          placeholder="Account 1 — Main" autoComplete="off" className="studio-step-input mt-2 block w-full p-3"/>
      </label>
      <label className="text-xs text-slate-300">Gemini API key
        <input aria-label="New Gemini API key" type="password" value={secret} autoComplete="off" spellCheck={false}
          onChange={e=>setSecret(e.target.value)} placeholder="AQ.Ab… or AIza… (key or .env value)" className="studio-step-input mt-2 block w-full p-3"/>
      </label>
      <button type="submit" disabled={busy||!label.trim()||!secret.trim()}
        className="liquid-btn-primary px-4 py-3 text-xs">Add key</button>
    </form>
    {message&&<p role="status" className="text-xs text-emerald-200">{message}</p>}
    <div className="space-y-2">
      {loading&&<p className="text-xs text-slate-400">Loading vault…</p>}
      {!loading&&keys.length===0&&<p className="rounded-xl border border-white/10 p-3 text-xs text-slate-400">
        No keys saved yet. If GEMINI_API_KEY exists in .env.local, Studio continues using it as a fallback.
      </p>}
      {keys.map(item=><div key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/15 p-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-white">{item.label}</p>
          <p className="mt-1 font-mono text-xs text-slate-400">{item.maskedKey}</p>
          <p className="mt-1 text-xs text-slate-400">
            <span className={item.status==='active'?'text-emerald-300':item.status==='cooldown'?'text-amber-300':'text-rose-300'}>
              {item.status==='active'?'● Active':item.status==='cooldown'?'○ Cooldown':'× Disabled / Invalid'}
            </span>
            {' · '}{item.totalCalls} call{item.totalCalls===1?'':'s'}
            {item.status==='cooldown'&&item.cooldownUntil?(' · Retry after '+new Date(item.cooldownUntil).toLocaleTimeString()):''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {item.status!=='active'?
            <button type="button" disabled={busy} onClick={()=>void action('PATCH',{id:item.id,action:'activate'})}
              className="rounded-lg border border-emerald-500/30 px-3 py-2 text-xs text-emerald-200">Reactivate</button>:
            <button type="button" disabled={busy} onClick={()=>void action('PATCH',{id:item.id,action:'disable'})}
              className="rounded-lg border border-white/20 px-3 py-2 text-xs text-slate-200">Disable</button>}
          <button type="button" disabled={busy} onClick={()=>{if(deleteId!==item.id){setDeleteId(item.id);return;}void action('DELETE',{id:item.id});}}
            className="rounded-lg border border-rose-500/25 px-3 py-2 text-xs text-rose-300">
            {deleteId===item.id?'Confirm delete?':'Delete'}
          </button>
        </div>
      </div>)}
    </div>
    <p className="text-xs text-slate-500">Secrets are stored in .studio-private/gemini_keys.json (outside public assets), and never sent back to the browser. Different keys do not guarantee separate quotas if their projects share limits.</p>
  </section>;
}
