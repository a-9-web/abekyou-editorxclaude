import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/studio/analyze-visuals/route';

const originalKey = process.env.GEMINI_API_KEY;
const script = 'A person looks at the phone. They close the phone.';
const plan = {
  title: 'A Story',
  scenes: [{
    title: 'Scene 1(i) - the phone',
    narration: script,
    visualPrompt: 'The phone is held in the same room.',
    visualIndex: 0,
    transition: 'fade',
    duration: 7,
  }],
};
const sheets = [{
  mimeType: 'image/jpeg', data: 'aGVsbG8=', indices: [0],
}];
const assets = [{ index: 0, name: 'phone.png' }];
const geminiResponse = (payload: unknown) => ({
  candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }],
});
const provider = vi.fn();
let now = 100000;
async function call(payload: Record<string, unknown>) {
  return POST(new NextRequest('http://localhost:3000/api/studio/analyze-visuals', {
    method: 'POST', body: JSON.stringify(payload),
    headers: { 'content-type': 'application/json' },
  }));
}
beforeEach(() => {
  now += 15000; // respect the endpoint's real 12-second free-tier cooldown
  vi.spyOn(Date, 'now').mockReturnValue(now);
  process.env.GEMINI_API_KEY = 'test-key-not-a-secret';
  provider.mockReset();
  vi.stubGlobal('fetch', provider);
});
afterEach(() => {
  if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = originalKey;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Phase 2 Stage 2 — dual-mode vision endpoint integration', () => {
  it('rejects a missing reviewer plan BEFORE any Gemini API call', async () => {
    const response = await call({ mode: 'reviewer', script, plan: null, scenes: [], assets, sheets });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/valid direction JSON/);
    expect(provider).not.toHaveBeenCalled();
  });

  it('reviewer inspects actual contact sheets and returns corrections and missing slots', async () => {
    provider.mockResolvedValueOnce(new Response(JSON.stringify(geminiResponse({
      matches: [{ assetIndex: 0, sceneIndex: 0, description: 'phone', reason: 'visible match', confidence: .98 }],
      cues: [{sceneIndex:0,kind:'zoom',focus:'left',color:'yellow',start:.2,end:.8}],
      needs: [{sceneIndex:0,kind:'variation',referenceAssetIndex:0,
        prompt:'Use same framing, turn screen off.', why:'Physical state changes'}],
      cuts: [],
      findings: [{sceneIndex:0,severity:'warning',message:'Frame does not show the phone screen switched off.'}],
      transitionFixes: [{sceneIndex:0,reason:'Micro-actions should use no transition.'}],
    })), {status:200,headers:{'content-type':'application/json'}}));
    const response = await call({
      mode:'reviewer',script,plan,scenes:plan.scenes,assets,sheets,style:'stickman',batchSize:22,
    });
    expect(response.status).toBe(200);
    const result=await response.json();
    expect(result.mode).toBe('reviewer');
    expect(result.plan.scenes[0].narration).toBe(script);
    expect(result.matches[0].assetIndex).toBe(0);
    expect(result.direction).toBeUndefined(); // flat API response for old inspector compatibility
    expect(result.needs[0].prompt).toBe('Use same framing, turn screen off.');
    expect(result.findings[0].severity).toBe('warning');
    expect(result.transitionFixes).toHaveLength(1);
    const req=JSON.parse(provider.mock.calls[0][1].body);
    expect(req.contents[0].parts.some((part: {inline_data?:unknown}) => Boolean(part.inline_data))).toBe(true);
    expect(req.contents[0].parts[0].text).toContain('REVIEWER');
    expect(req.contents[0].parts[0].text).toContain('22 generated images');
    expect(req.contents[0].parts[0].text).toContain(script);
  });

  it('generator requires no pre-pasted plan and validates complete authored narration', async () => {
    provider.mockResolvedValueOnce(new Response(JSON.stringify(geminiResponse({
      plan:{
        title:'Generated Script Direction',
        scenes:[
          {title:'Scene 1',narration:'A person looks at the phone.',visualIndex:0,duration:3,effect:'zoom',transition:'none',visualPrompt:'Phone in frame'},
          {title:'Scene 1(i)',narration:'They close the phone.',visualIndex:0,duration:3,effect:'none',transition:'none',visualPrompt:'Same setup. Require phone-off variation.'},
        ],
      },
      matches:[],cues:[],needs:[{sceneIndex:1,kind:'variation',referenceAssetIndex:null,
        prompt:'Generate same framing, turned off screen',why:'Phone changes'}],cuts:[],
    })), {status:200,headers:{'content-type':'application/json'}}));
    const response = await call({mode:'generator',script,scenes:[],assets:[],sheets:[],style:'stickman'});
    expect(response.status).toBe(200);
    const output=await response.json();
    expect(output.mode).toBe('generator');
    expect(output.plan.scenes).toHaveLength(2);
    expect(output.plan.scenes[1].transition).toBe('none');
    expect(output.needs).toHaveLength(1);
    expect(provider).toHaveBeenCalledTimes(1);
  });

  it('generator rejects unfaithful missing script passages instead of overwriting a project', async () => {
    provider.mockResolvedValueOnce(new Response(JSON.stringify(geminiResponse({
      plan:{title:'Incomplete',scenes:[{narration:'A person looks at the phone.',visualIndex:0}]},
      matches:[],needs:[],cues:[],cuts:[],
    })), {status:200,headers:{'content-type':'application/json'}}));
    // Distinct style bypasses the intentional one-hour identical-request cache.
    const response = await call({mode:'generator',script,scenes:[],assets:[],sheets:[],style:'documentary'});
    expect(response.status).toBe(502);
    expect((await response.json()).error).toMatch(/exactly cover/);
  });
});
