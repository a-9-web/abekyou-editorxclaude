/** Editable channel-wide visual prompt bibles (distinct from project media). */
export interface ChannelStyle {
  id:string; name:string; assetPromptTemplate:string; storyboardPromptTemplate:string;
}
export const DEFAULT_CHANNEL_STYLES:ChannelStyle[]=[
  {id:'stickman',name:'Stickman Minimalist',
    assetPromptTemplate:'Minimalist stickman drawings. Consistent white oval head, three short black hairs, fixed hoodie palette, black limbs, clean 16:9 vector scenes. Preserve character identity and backgrounds across sequential beats.',
    storyboardPromptTemplate:'Narrate visually with concise stickman actions. Split at meaningful beats; preserve exact spoken wording and zero-based uploaded image indices. Keep physical micro-actions as sub-scenes and use transition none when continuing the same shot.'},
  {id:'documentary',name:'Documentary',
    assetPromptTemplate:'Cinematic documentary visual realism, consistent lens, subjects, era, motivated lighting, natural textures, accurate historical representation and coherent 16:9 composition.',
    storyboardPromptTemplate:'Documentary pacing with focused establishing shots and restrained transitions. Keep speaker narration verbatim; never present unverified images as archival evidence.'},
  {id:'flat-2d',name:'2D Flat',
    assetPromptTemplate:'Modern 2D flat illustration, crisp vector geometry, consistent outlines and palette, approachable shapes, fixed character silhouettes and clean 16:9 layout.',
    storyboardPromptTemplate:'Map each clear idea to an expressive 2D composition. Prefer short visual beats and reuse global visual indices for digital pan or zoom.'},
  {id:'oil-painting',name:'Cinematic Oil Painting',
    assetPromptTemplate:'Cinematic oil-painted imagery, consistent painterly edges, impasto and canvas texture, recurring character anatomy and palette, 16:9.',
    storyboardPromptTemplate:'Narrate as painterly cinematic scenes; use emotionally motivated gentle camera moves and preserve composition across variants.'},
  {id:'dark-noir',name:'Dark Noir',
    assetPromptTemplate:'Dark noir graphic novel single-panel shots, inked shadows, consistent coat and character silhouettes, rainy or foggy atmosphere only where appropriate, 16:9.',
    storyboardPromptTemplate:'Create a cohesive noir sequence with clear filmic shot continuity. Use motivated cuts and preserve verbatim narrator speech.'},
];
const ID=/^[a-z][a-z0-9-]{1,39}$/;
export function normalizeChannelStyles(value:unknown):ChannelStyle[]{
  if(!Array.isArray(value)||value.length>40)throw new Error('Channel styles must be an array of at most 40 presets.');
  const seen=new Set<string>();
  return value.map((item:unknown)=>{
    if(!item||typeof item!=='object'||Array.isArray(item))throw new Error('Invalid channel style entry.');
    const v=item as Record<string,unknown>;
    if(typeof v.id!=='string'||!ID.test(v.id)||seen.has(v.id))throw new Error('Invalid or duplicate style ID.');
    seen.add(v.id);
    if(typeof v.name!=='string'||!v.name.trim()||v.name.length>80)throw new Error('Invalid style name.');
    for(const key of ['assetPromptTemplate','storyboardPromptTemplate']){
      if(typeof v[key]!=='string'||!String(v[key]).trim()||String(v[key]).length>6000)
        throw new Error('Invalid '+key+' for style '+v.id+'.');
    }
    return {id:v.id,name:v.name.trim(),assetPromptTemplate:v.assetPromptTemplate as string,
      storyboardPromptTemplate:v.storyboardPromptTemplate as string};
  });
}
export function styleById(styles:readonly ChannelStyle[],id:string):ChannelStyle{
  return styles.find(item=>item.id===id)||styles[0]||DEFAULT_CHANNEL_STYLES[0];
}
