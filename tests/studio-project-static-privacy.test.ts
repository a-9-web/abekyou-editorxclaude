import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { proxy } from '@/proxy';

describe('Private project source files cannot be fetched from public/',()=>{
  const base='http://localhost:3000/projects/my-video-aa1111/';
  it('blocks project manifests and source script/direction sidecars',()=>{
    for(const source of ['project.json','transcript/script.txt','direction/direction.json',
      'direction/asset-prompt.txt','direction/direction-prompt.txt']) {
      expect(proxy(new NextRequest(base+source)).status).toBe(404);
    }
  });
  it('keeps project media available to the browser and Remotion',()=>{
    for(const filename of ['assets/scene.png','audio/voice.wav','exports/final_my-video-aa1111.mp4']) {
      expect(proxy(new NextRequest(base+filename)).status).toBe(200);
    }
  });
});
