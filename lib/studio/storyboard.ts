import type {StudioScene,StudioAsset} from './plan';
import {estimatedDuration,MAX_STUDIO_SCENES} from './plan';
/** Reuses existing matches; fills blank beats from zero-based images in order. */
export function assignSequentialAssets(scenes:StudioScene[],assets:StudioAsset[]):StudioScene[]{
  const occupied=new Set(scenes.filter(s=>s.visualIndex!==null&&!!assets[s.visualIndex]).map(s=>s.visualIndex));
  let next=0;
  return scenes.map(scene=>{
    if(scene.imageUrl||(scene.visualIndex!==null&&!!assets[scene.visualIndex]))return scene;
    while(next<assets.length&&occupied.has(next))next++;
    if(next>=assets.length)return {...scene,visualIndex:null,imageUrl:''};
    const visualIndex=next++;occupied.add(visualIndex);
    return {...scene,visualIndex,imageUrl:''};
  });
}
/** Splits a spoken beat at a word/sentence boundary, never silently duplicates valid audio. */
export function splitStoryboardBeat(scenes:StudioScene[],index:number):StudioScene[]{
  if(!Number.isInteger(index)||index<0||index>=scenes.length)throw new Error('Invalid storyboard scene.');
  if(scenes.length>=MAX_STUDIO_SCENES)throw new Error('Maximum 80 storyboard beats.');
  const original=scenes[index];const text=original.narration.trim();
  const words=text.split(/\s+/).filter(Boolean);
  if(words.length<2)throw new Error('A beat needs at least two words to split.');
  let pivot=Math.floor(words.length/2);
  const points=words.map((w,i)=>/[.!?;,:]$/.test(w)&&i>=1&&i<words.length-1?i+1:-1)
    .filter(n=>n>0&&n<words.length);
  if(points.length)pivot=points.reduce((best,n)=>Math.abs(n-words.length/2)<Math.abs(best-words.length/2)?n:best,points[0]);
  const first=words.slice(0,pivot).join(' '),second=words.slice(pivot).join(' ');
  const reset={audioUrl:'',wordTimings:undefined,wordTimingsAudioUrl:undefined,wordTimingSource:undefined} as const;
  const before:StudioScene={...original,...reset,narration:first,duration:estimatedDuration(first)};
  const after:StudioScene={...original,...reset,id:original.id+'-split-'+Date.now().toString(36),
    title:original.title+' (ii)',narration:second,duration:estimatedDuration(second),
    transition:'none',sfx:'',sfxUrl:'',visualCues:[],pendingAssets:[]};
  return [...scenes.slice(0,index),before,after,...scenes.slice(index+1)];
}
