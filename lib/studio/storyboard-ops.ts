import type {StudioScene} from './plan';
import {MAX_STUDIO_SCENES,estimatedDuration} from './plan';

/** Add a blank script-driven beat without touching existing media references. */
export function insertStoryboardScene(scenes:readonly StudioScene[],at:number,id:string):StudioScene[]{
  if(scenes.length>=MAX_STUDIO_SCENES)throw new Error('Storyboard is limited to 80 beats.');
  if(!Number.isInteger(at)||at<0||at>scenes.length)throw new Error('Invalid insert position.');
  if(!id||scenes.some(scene=>scene.id===id))throw new Error('New beat must have a unique ID.');
  const scene:StudioScene={
    id,title:'New scene',narration:'',visualPrompt:'',visualIndex:null,
    duration:3,effect:'none',transition:'none',sfx:'',imageUrl:'',audioUrl:'',sfxUrl:'',
  };
  return [...scenes.slice(0,at),scene,...scenes.slice(at)];
}
/** Reordering retains exact object identities, audio, timing and scene cue attachments. */
export function moveStoryboardScene(scenes:readonly StudioScene[],from:number,to:number):StudioScene[]{
  if(!Number.isInteger(from)||!Number.isInteger(to)||from<0||to<0||from>=scenes.length||to>=scenes.length)
    throw new Error('Invalid scene reorder.');
  if(from===to)return [...scenes];
  const next=[...scenes];const [selected]=next.splice(from,1);next.splice(to,0,selected);return next;
}
export function deleteStoryboardScene(scenes:readonly StudioScene[],id:string):StudioScene[]{
  return scenes.filter(scene=>scene.id!==id);
}
/** Editing spoken words invalidates only the matching take and its word timestamps. */
export function updateStoryboardNarration(scenes:readonly StudioScene[],id:string,narration:string):StudioScene[]{
  return scenes.map(scene=>scene.id!==id||scene.narration===narration ? scene : {
    ...scene,narration,audioUrl:'',wordTimings:undefined,wordTimingsAudioUrl:undefined,
    wordTimingSource:undefined,duration:estimatedDuration(narration),
  });
}
