// @vitest-environment jsdom
import React, { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { StudioPipelineNav } from '@/components/studio/StudioPipelineNav';
import { normalizeStudioTab, studioStepCompletion, type StudioTab } from '@/lib/studio/navigation';

const incomplete = studioStepCompletion({
  script:'Ready script',assetCount:0,sceneCount:0,voicedScenes:0,matchedScenes:0,hasSubtitles:false,approved:false,
});

beforeEach(() => {
  window.localStorage.clear();
});

function Harness({ initial=1 }: { initial?: StudioTab }) {
  const [selected, setSelected] = useState<StudioTab>(() => initial);
  const [title, setTitle] = useState('Project A');
  const [completion, setCompletion] = useState(incomplete);
  return <div>
    <StudioPipelineNav
      activeTab={selected} completion={completion} title={title} wordCount={64} sceneCount={2}
      busy={false}
      onTabChange={id => {
        setSelected(id);
        window.localStorage.setItem('demo.draft', JSON.stringify({ activeTab:id }));
      }}
      onTitleChange={setTitle} onReset={() => setSelected(1)}
    />
    <span data-testid="active-tab">{selected}</span>
    <button onClick={() => setCompletion(studioStepCompletion({
      script:'Hello', assetCount:2, sceneCount:2, voicedScenes:2, matchedScenes:2,
      hasSubtitles:true, approved:true,
    }))}>Complete project</button>
  </div>;
}

describe('Standalone Studio top pipeline navigation', () => {
  it('shows 6 clickable tabs, active aria state, brand and editable project title', () => {
    render(<Harness />);
    const steps = screen.getAllByRole('tab');
    expect(steps).toHaveLength(6);
    expect(steps.map(t => t.textContent)).toEqual(expect.arrayContaining([
      expect.stringContaining('Script & Style'),expect.stringContaining('Assets'),
      expect.stringContaining('Direction'),expect.stringContaining('Voiceover'),
      expect.stringContaining('Timeline & Subtitles'),expect.stringContaining('Preview & Export'),
    ]));
    expect(screen.getByText('Studio')).toBeInTheDocument();
    expect(screen.getByLabelText('Navbar project title')).toHaveValue('Project A');
    expect(screen.getByLabelText('Project word and scene count')).toHaveTextContent('64 words · 2 scenes');
    expect(screen.getByRole('tab',{name:/Script & Style/})).toHaveAttribute('aria-selected','true');
  });
  it('switches to any step directly and persists the tab in a project-shaped storage payload', () => {
    const view=render(<Harness />);
    fireEvent.click(screen.getByRole('tab',{name:/Timeline & Subtitles/}));
    expect(screen.getByTestId('active-tab')).toHaveTextContent('5');
    expect(screen.getByRole('tab',{name:/Timeline & Subtitles/})).toHaveAttribute('aria-selected','true');
    const saved=JSON.parse(window.localStorage.getItem('demo.draft')!);
    expect(normalizeStudioTab(saved.activeTab)).toBe(5);
    view.unmount();
    render(<Harness initial={normalizeStudioTab(saved.activeTab)} />);
    expect(screen.getByRole('tab',{name:/Timeline & Subtitles/})).toHaveAttribute('aria-selected','true');
  });
  it('uses keyboard left/right/home/end navigation and updates title pill', () => {
    render(<Harness />);
    const first=screen.getByRole('tab',{name:/Script & Style/});
    fireEvent.keyDown(first,{key:'ArrowRight'});
    expect(screen.getByTestId('active-tab')).toHaveTextContent('2');
    fireEvent.keyDown(screen.getByRole('tab',{name:/Assets/}),{key:'End'});
    expect(screen.getByTestId('active-tab')).toHaveTextContent('6');
    fireEvent.keyDown(screen.getByRole('tab',{name:/Preview & Export/}),{key:'Home'});
    expect(screen.getByTestId('active-tab')).toHaveTextContent('1');
    fireEvent.change(screen.getByLabelText('Navbar project title'),{target:{value:'Edited project'}});
    expect(screen.getByLabelText('Navbar project title')).toHaveValue('Edited project');
  });
  it('shows completed, active and upcoming stage indicators that react to progress', () => {
    render(<Harness />);
    expect(screen.getByLabelText('Script & Style complete')).toBeInTheDocument();
    expect(screen.getByLabelText('Assets incomplete')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Complete project'}));
    for (const label of ['Script & Style','Assets','Direction','Voiceover','Timeline & Subtitles','Preview & Export']) {
      expect(screen.getByLabelText(label+' complete')).toBeInTheDocument();
    }
  });
  it('has a visible, functional project reset button', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('tab',{name:/Direction/}));
    expect(screen.getByTestId('active-tab')).toHaveTextContent('3');
    fireEvent.click(screen.getByRole('button',{name:'Reset Project'}));
    expect(screen.getByTestId('active-tab')).toHaveTextContent('1');
  });
});
