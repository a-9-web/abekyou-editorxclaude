// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { createElement } from 'react';

const routerPush=vi.fn();
vi.mock('next/navigation',()=>({useRouter:()=>({push:routerPush})}));
vi.mock('next/link',()=>({default:({href,children,...rest}:{href:string;children:React.ReactNode})=>
  createElement('a',{href,...rest},children)}));
vi.mock('@/components/studio/GeminiKeyVaultPanel',()=>({GeminiKeyVaultPanel:()=>null}));

import ProjectHub from '@/app/page';

beforeEach(()=>{
  localStorage.clear();
  routerPush.mockReset();
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(JSON.stringify({projects:[]}),{status:200})));
});

describe('Standalone Studio project home hub',()=>{
  it('opens the project library at root instead of redirecting into a shared draft',async()=>{
    render(createElement(ProjectHub));
    expect(await screen.findByText('Every video. One studio.')).toBeInTheDocument();
    expect(screen.getByRole('button',{name:/Create Project/})).toBeInTheDocument();
    expect(screen.getByText('Your first project starts here.')).toBeInTheDocument();
    expect(routerPush).not.toHaveBeenCalled();
  });
  it('creates a project and opens its own slug-scoped Studio route',async()=>{
    const fetcher=vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({projects:[]}),{status:200}))
      .mockResolvedValueOnce(new Response(JSON.stringify({project:{slug:'my-film-123abc'}}),{status:201}));
    vi.stubGlobal('fetch',fetcher);
    render(createElement(ProjectHub));
    fireEvent.change(screen.getByLabelText('New project title'),{target:{value:'My Film'}});
    fireEvent.click(screen.getByRole('button',{name:/Create Project/}));
    await waitFor(()=>expect(routerPush).toHaveBeenCalledWith('/studio?project=my-film-123abc'));
    expect(JSON.parse(fetcher.mock.calls[1][1].body).title).toBe('My Film');
  });
});
