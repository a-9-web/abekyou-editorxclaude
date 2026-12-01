import type {VoiceEngine,KokoroVoice} from './production-voice';
export interface VoiceProfile {
  name:string;engine:VoiceEngine;voice:string;kokoroVoice:KokoroVoice;
  geminiVoiceModel:string;geminiVoiceName:string;geminiVoiceStyle:string;
}
export const VOICE_PROFILE_KEY='abekyo.studio.voice-profiles.v1';
export function normalizeVoiceProfiles(value:unknown):VoiceProfile[]{
  if(!Array.isArray(value))return [];
  return value.slice(0,30).filter((v):v is VoiceProfile=>{
    if(!v||typeof v!=='object')return false;
    const p=v as VoiceProfile;
    return typeof p.name==='string'&&p.name.trim().length>0&&p.name.length<=60 &&
      ['edge','gemini','kokoro'].includes(p.engine) &&
      typeof p.voice==='string'&&typeof p.kokoroVoice==='string'&&
      typeof p.geminiVoiceModel==='string'&&typeof p.geminiVoiceName==='string'&&
      typeof p.geminiVoiceStyle==='string';
  });
}
export function loadVoiceProfiles(storage:Pick<Storage,'getItem'>):VoiceProfile[]{
  try{return normalizeVoiceProfiles(JSON.parse(storage.getItem(VOICE_PROFILE_KEY)||'[]'));}
  catch{return [];}
}
export function saveVoiceProfiles(storage:Pick<Storage,'setItem'>,profiles:VoiceProfile[]){
  storage.setItem(VOICE_PROFILE_KEY,JSON.stringify(normalizeVoiceProfiles(profiles)));
}
