import {describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import path from 'node:path';
const page=readFileSync(path.join(process.cwd(),'app/studio/page.tsx'),'utf8');
const assets=page.split('{activeTab === 2 &&')[1]?.split('{activeTab === 3 &&')[0]??'';
const storyboard=page.split('{activeTab === 3 &&')[1]?.split('{activeTab === 4 &&')[0]??'';
describe('CapCut storyboard pipeline composition',()=>{
  it('keeps asset batch, sequential upload and storyboard JSON ingestion in this order',()=>{
    const labels=['Style & Asset Batch Prompt','Sequential Asset Uploader','Storyboard Breakdown Prompt & Ingestion'];
    const offsets=labels.map(label=>assets.indexOf(label));
    expect(offsets.every(x=>x>=0)).toBe(true);
    expect(offsets).toEqual([...offsets].sort((a,b)=>a-b));
    expect(assets).toContain('Copy Storyboard Breakdown Prompt');
    expect(assets).toContain('Populate Storyboard');
    expect(assets).toContain('importDirectorPlan()');
  });
  it('removes the overlapping director generators and supports blank art slots',()=>{
    expect(storyboard).not.toContain('Auto-Generate Direction');
    expect(storyboard).not.toContain('Apply Pasted Direction JSON');
    expect(storyboard).toContain('PendingAssetDropZone');
    expect(storyboard).toContain('Upload image');
    expect(storyboard).toContain('＋ Add scene');
    expect(storyboard).toContain('Add narrator');
  });
  it('preserves matched narration recordings while importing JSON',()=>{
    expect(page).toContain('lockDirectionScenes(scenes,plan.scenes)');
    expect(page).toContain('assignSequentialAssets(next,assets)');
  });
});
