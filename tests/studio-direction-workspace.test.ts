import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** Guard the integrated Studio route against accidentally reintroducing the
 * legacy overlapping controls during future UI edits. Behavioural scene
 * preservation and visual-cue application are exercised in scene-lock tests.
 */
const page=readFileSync(path.join(process.cwd(),'app/studio/page.tsx'),'utf8');
const direction=page.split('{activeTab === 3 &&')[1]?.split('{activeTab === 4 &&')[0] ?? '';
describe('Unified Direction workspace composition',()=>{
  it('offers one manual import path and one separate API path',()=>{
    expect(direction).toContain('Apply Pasted Direction JSON');
    expect(direction).toContain('Review Pasted JSON with Vision AI');
    expect(direction).toContain("runDirectionEngine('reviewer')");
    expect(direction).toContain('Auto-Generate Direction from Script & Assets (API)');
    expect(direction).toContain("runDirectionEngine('generator')");
    expect(direction).toContain('Approve & Apply AI Direction');
  });
  it('keeps scene plan summary and pending variation uploads visible in Tab 3',()=>{
    expect(direction).toContain('Locked Scene Plan Preview');
    expect(direction).toContain('PendingAssetDropZone');
    expect(direction).toContain('Continue to Step 4: Voiceover');
    expect(direction).not.toContain('Optional AI Visual Inspector');
    expect(direction).not.toContain('Dual-Mode Direction Engine');
  });
  it('shares the audio-safe locking helper across pasted JSON and AI approval',()=>{
    expect(page).toContain('const next = lockDirectionScenes(scenes,plan.scenes)');
    expect(page).toContain('const proposed = lockDirectionScenes(scenes,report.plan.scenes)');
  });
});
