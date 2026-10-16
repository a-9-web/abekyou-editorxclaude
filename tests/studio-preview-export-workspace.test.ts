import { describe,expect,it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
const page=readFileSync(path.join(process.cwd(),'app/studio/page.tsx'),'utf8');
const tab=page.split('{activeTab === 6 &&')[1]?.split('{activeTab > 1 &&')[0]??'';
const renderer=readFileSync(path.join(process.cwd(),'app/api/render/route.ts'),'utf8');
describe('Step 6 — cinema and pre-flight export console',()=>{
  it('previews the true composition with controls and matching caption/music props',()=>{
    expect(tab).toContain('component={ProductVideo}');
    expect(tab).toContain('cinemaPlayerRef');
    expect(tab).toContain('allowFullscreen');
    expect(tab).toContain('Scrub cinema preview');
    expect(tab).toContain('bgmStartTime,bgmEndTime');
    expect(tab).toContain('clips, productName:title');
    const composition=readFileSync(path.join(process.cwd(),'src/ProductVideo.tsx'),'utf8');
    expect(composition).toContain('showLegacySubtitle={!subtitles || subtitles.length === 0}');
  });
  it('gates the render button behind approval and required assets',()=>{
    expect(tab).toContain('Scene & Asset Coverage');
    expect(tab).toContain('Narration Status');
    expect(tab).toContain('Unresolved Variation Slots');
    expect(tab).toContain('approvalChecklist.canExport');
    expect(tab).toContain('I approve this video for final rendering.');
    expect(tab).toContain('Render Approved ');
    expect(tab).toContain('Fix in Timeline');
    expect(tab).toContain('Fix in Voiceover');
  });
  it('displays streaming progress and completed, downloadable project MP4',()=>{
    expect(tab).toContain('role="progressbar"');
    expect(tab).toContain('Download MP4');
    expect(tab).toContain('lastExport.filename');
    expect(page).toContain('projectSlug,clips,subtitles');
    expect(page).toContain('timestamp:new Date().toISOString()');
    expect(page).toContain('saveQueueRef.current.save(latestProjectStateRef.current)');
    expect(renderer).toContain('if (studioTarget) await rename(outputLocation,studioTarget.file)');
  });
});
