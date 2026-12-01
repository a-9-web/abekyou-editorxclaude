'use client';

import React from 'react';
import { STUDIO_STEPS, type StudioTab, type StudioProgress } from '@/lib/studio/navigation';

interface StudioPipelineNavProps {
  activeTab: StudioTab;
  completion: StudioProgress;
  title: string;
  wordCount: number;
  sceneCount: number;
  busy: boolean;
  projectSlug?: string;
  projectChoices?: Array<{slug:string;title:string}>;
  onNavigateProject?: (slug?:string) => void | Promise<void>;
  onTabChange: (tab: StudioTab) => void;
  onTitleChange: (next: string) => void;
  onReset: () => void;
}

/** One sticky, keyboard-accessible nav for the full Studio pipeline. */
export function StudioPipelineNav({
  activeTab, completion, title, wordCount, sceneCount, busy,
  projectSlug, projectChoices=[],onNavigateProject,
  onTabChange, onTitleChange, onReset,
}: StudioPipelineNavProps) {
  return (
    <header className="liquid-glass-nav sticky top-0 z-50 w-full" aria-label="Production studio top bar">
      <div className="mx-auto flex max-w-[1680px] flex-col gap-3 px-4 py-3 xl:flex-row xl:items-center xl:gap-5 xl:px-8">
        <div className="flex min-w-0 shrink-0 items-center gap-3">
          <div aria-label="Studio logo" className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-indigo-400/40 bg-indigo-500/20 font-black tracking-tight text-indigo-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]">
            S
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-indigo-200">Studio</p>
            <label className="sr-only" htmlFor="studio-nav-project-title">Project title</label>
            <input
              id="studio-nav-project-title"
              aria-label="Navbar project title"
              value={title}
              onChange={event => onTitleChange(event.target.value)}
              maxLength={150}
              className="mt-1 block w-40 max-w-[44vw] truncate rounded-full border border-white/10 bg-white/[0.05] px-3 py-1 text-sm font-medium text-white outline-none focus:border-indigo-400 sm:w-48"
            />
          </div>
          <span aria-label="Project word and scene count" className="hidden whitespace-nowrap rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11px] text-slate-300 sm:inline-flex">
            {wordCount} words · {sceneCount} scenes
          </span>
        </div>
        <nav aria-label="Studio production steps" className="min-w-0 flex-1">
          <div role="tablist" aria-label="Studio workflow" className="liquid-glass-card flex min-w-0 gap-1 overflow-x-auto rounded-2xl p-1.5">
            {STUDIO_STEPS.map((step, index) => {
              const selected = step.id === activeTab;
              const complete = completion[step.id];
              return (
                <button
                  key={step.id}
                  role="tab"
                  id={'studio-step-tab-' + step.id}
                  aria-controls={'studio-step-panel-' + step.id}
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => onTabChange(step.id)}
                  onKeyDown={event => {
                    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
                    event.preventDefault();
                    const next = event.key === 'Home' ? 0 :
                      event.key === 'End' ? STUDIO_STEPS.length-1 :
                      (index + (event.key === 'ArrowRight' ? 1 : -1) + STUDIO_STEPS.length) % STUDIO_STEPS.length;
                    const candidate = STUDIO_STEPS[next];
                    onTabChange(candidate.id);
                    const navButton = event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(
                      '#studio-step-tab-' + candidate.id);
                    navButton?.focus();
                  }}
                  className={'group flex shrink-0 items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold whitespace-nowrap transition-all duration-150 ' +
                    (selected
                      ? 'bg-indigo-500/20 text-white shadow-[inset_0_0_0_1px_rgba(129,140,248,0.45),0_0_14px_rgba(99,102,241,0.18)]'
                      : 'text-slate-400 hover:bg-white/[0.07] hover:text-white')}
                >
                  <span aria-hidden="true" className={'flex size-6 items-center justify-center rounded-full border text-[11px] ' +
                    (selected ? 'border-indigo-300/60 bg-indigo-500/30 text-white' :
                      complete ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : 'border-white/10 text-slate-400')}>
                    {step.id}
                  </span>
                  <span>{step.title}</span>
                  <span
                    title={complete ? 'Step complete' : selected ? 'Current step' : 'Step not yet complete'}
                    aria-label={complete ? step.title + ' complete' : step.title + ' incomplete'}
                    className={'ml-0.5 flex size-4 items-center justify-center rounded-full text-[10px] ' +
                      (complete ? 'bg-emerald-500/15 text-emerald-300' :
                        selected ? 'bg-indigo-400/20 text-indigo-200 shadow-[0_0_8px_rgba(129,140,248,0.45)]' :
                        'bg-slate-600/30 text-slate-500')}
                  >
                    {complete ? '✓' : '•'}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
        {projectSlug && onNavigateProject && <div className="flex shrink-0 items-center gap-2">
          <button type="button" disabled={busy} onClick={() => {void onNavigateProject();}}
            className="rounded-xl border border-white/15 bg-white/[0.04] px-3 py-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10">
            All Projects
          </button>
          <label className="sr-only" htmlFor="studio-project-switcher">Switch project</label>
          <select id="studio-project-switcher" aria-label="Switch project" disabled={busy}
            value={projectSlug} onChange={e => {if(e.target.value!==projectSlug) void onNavigateProject(e.target.value);}}
            className="max-w-40 rounded-xl border border-white/15 bg-[#202435] px-2 py-2.5 text-xs text-white">
            {projectChoices.length ? projectChoices.map(project=><option value={project.slug} key={project.slug}>{project.title}</option>)
              : <option value={projectSlug}>{title}</option>}
          </select>
        </div>}
        <button
          type="button"
          onClick={onReset}
          disabled={busy}
          title="Reset script, scene plan and asset references; channel defaults remain saved"
          className="w-fit shrink-0 rounded-xl border border-rose-400/25 bg-rose-500/[0.06] px-4 py-2.5 text-sm font-semibold text-rose-200 transition-all hover:border-rose-400/50 hover:bg-rose-500/15 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Reset Project
        </button>
      </div>
    </header>
  );
}
