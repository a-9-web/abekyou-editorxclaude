/** Four-stage CapCut-style Studio. Existing six-step projects are migrated on load. */
export const STUDIO_STEPS = [
  { id: 1, title: 'Script & Style' },
  { id: 2, title: 'Assets & Prompts' },
  { id: 3, title: 'Storyboard' },
  { id: 4, title: 'Preview & Export' },
] as const;
export type StudioTab = (typeof STUDIO_STEPS)[number]['id'];
export interface StudioProgressInput {
  script: string; assetCount: number; sceneCount: number;
  voicedScenes: number; matchedScenes: number; hasSubtitles: boolean; approved: boolean;
}
export type StudioProgress = Record<StudioTab,boolean>;
export function studioStepCompletion(data:StudioProgressInput):StudioProgress {
  const scripted=!!data.script.trim();
  const storyboard=data.sceneCount>0;
  const mediaReady=storyboard && data.matchedScenes===data.sceneCount &&
    data.voicedScenes===data.sceneCount && data.hasSubtitles;
  return {1:scripted,2:scripted && data.assetCount>0,3:storyboard,4:mediaReady&&data.approved};
}
/** From the old six-step version, 3/4/5 become storyboard, 6 becomes preview. */
export function migrateLegacyStudioTab(value:unknown):StudioTab {
  const n=Number(value);
  if(!Number.isInteger(n))return 1;
  if(n<=1)return 1;if(n===2)return 2;if(n>=3&&n<=5)return 3;if(n===6)return 4;
  return 1;
}
export function normalizeStudioTab(value:unknown):StudioTab {
  const n=Number(value);
  return Number.isInteger(n)&&n>=1&&n<=4?n as StudioTab:1;
}
export function studioWordCount(script:string):number{
  const t=script.trim();return t?t.split(/\s+/u).length:0;
}
export function studioSpeakingTime(words:number,wordsPerMinute=150):string{
  const totalSeconds=Math.round(words/wordsPerMinute*60);
  return Math.floor(totalSeconds/60)+':'+String(totalSeconds%60).padStart(2,'0');
}
