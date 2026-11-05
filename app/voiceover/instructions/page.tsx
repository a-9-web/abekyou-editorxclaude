'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import VoiceoverWorkspaceNav from '@/components/voiceover/VoiceoverWorkspaceNav';

type SavedCharacter = {
  id: string;
  name: string;
  model: string;
  voice: string;
  style: string;
};

type ChannelInstructionProfile = {
  id: string;
  name: string;
  instructions: string;
};

const CHARACTER_STORAGE_KEY = 'abekyo.voiceover.profiles.v1';
const CHANNEL_STORAGE_KEY = 'abekyo.voiceover.channel-instructions.v1';

const DEFAULT_CHANNEL_INSTRUCTIONS = [
  'CHANNEL CREATIVE BRIEF',
  'Write for a cinematic, emotionally engaging YouTube narration channel. Make the script sound natural when spoken aloud, not like an essay or an article.',
  '',
  'EDITORIAL GOALS',
  '- Open with a specific curiosity gap, striking image, dilemma, or emotionally relevant question. Avoid generic greetings and empty hype.',
  '- Establish the central promise early. Every section must move the story, deepen understanding, or increase emotional investment.',
  '- Prefer concrete images, active verbs, varied sentence length, and clear cause-and-effect over abstract filler.',
  '- Build a deliberate emotional arc: curiosity, context, escalation, revelation, consequence, and a satisfying close where appropriate.',
  '- Use transitions that make the next idea feel inevitable. Do not announce every section mechanically.',
  '- Write for one listener. Use direct, human language and natural contractions where suitable.',
  '- Avoid repetitive hooks, repeated conclusions, overused rhetorical questions, clichés, fake urgency, and unsupported claims.',
  '- Do not invent facts, quotes, statistics, sources, or real-world events. Flag uncertain facts for verification rather than presenting them as true.',
  '',
  'VOICEOVER-FIRST WRITING',
  '- The script must be ready for a single voiceover generation: complete, coherent, proofread, and free of placeholders.',
  '- Use punctuation to support natural breath and phrasing. Break very long sentences into speakable units without making the narration choppy.',
  '- Put the most important words near the end of a sentence when that improves emphasis. Avoid tongue-twisters and dense strings of names or numbers.',
  '- Spell out ambiguous abbreviations and format numbers, dates, currencies, and units so they are easy to say aloud.',
  '- Do not add camera directions, editing instructions, citations, markdown headings, or production notes unless they are genuinely needed and supported by Abekyo syntax.',
  '- Do not write multiple alternate versions, bracketed choices, or unresolved placeholders. Deliver one best final script.',
  '',
  'LENGTH AND PACING',
  '- Respect the requested duration and language. As a rough planning estimate, natural narration often runs around 125–150 spoken words per minute; use a slower target for reflective or dramatic material.',
  '- Estimate the spoken word count before finalizing. Do not pad the script to hit a duration; prioritize clarity and narrative momentum.',
  '- Use short pauses only where thought, emotion, or a reveal needs room. Do not scatter pause markers after every sentence.',
  '- Reserve longer silence for a meaningful transition, shock, realization, or scene change.',
  '',
  'CHARACTER AND DELIVERY',
  '- Check the live SAVED CHARACTER LIBRARY supplied below before assigning speakers.',
  '- Reuse a saved character when their identity and vocal role genuinely fit. Match the exact saved name in [VOICE: ...].',
  '- Keep each recurring character consistent. Do not rename a saved character or invent a new saved profile.',
  '- Keep permanent vocal identity in the saved profile. Use [STYLE: ...] only for a temporary, scene-specific delivery change.',
  '- Use dialogue only when it adds story, contrast, or immediacy. Do not turn every paragraph into a conversation.',
  '- If no saved character fits, keep the passage as default narration or clearly tell the user a new profile would be needed; never assign a mismatched voice just to use a profile.',
  '',
  'FINAL QUALITY PASS',
  '- Read the complete script as audio, not silently. Fix awkward breath points, repeated wording, unclear pronouns, abrupt transitions, and sentences that are hard to say.',
  '- Check every [VOICE: ...] name against the supplied saved character list.',
  '- Check that every [STYLE: ...] is concise, actionable, and temporary.',
  '- Output one complete Abekyo-ready script and nothing before or after it.',
].join('\n');

const DEFAULT_CHANNEL: ChannelInstructionProfile = {
  id: 'general-channel',
  name: 'General channel',
  instructions: DEFAULT_CHANNEL_INSTRUCTIONS,
};

function readCharacters(): SavedCharacter[] {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(CHARACTER_STORAGE_KEY) || 'null');
    if (!Array.isArray(raw)) return [];
    return raw.filter((item): item is SavedCharacter =>
      !!item && typeof item === 'object' &&
      typeof item.id === 'string' && typeof item.name === 'string' &&
      typeof item.model === 'string' && typeof item.voice === 'string' &&
      typeof item.style === 'string',
    ).slice(0, 30);
  } catch {
    return [];
  }
}

function readChannelProfiles(): ChannelInstructionProfile[] {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(CHANNEL_STORAGE_KEY) || 'null');
    if (!Array.isArray(raw)) return [DEFAULT_CHANNEL];
    const valid = raw.filter((item): item is ChannelInstructionProfile =>
      !!item && typeof item === 'object' &&
      typeof item.id === 'string' && typeof item.name === 'string' &&
      typeof item.instructions === 'string',
    ).slice(0, 20);
    return valid.length ? valid : [DEFAULT_CHANNEL];
  } catch {
    return [DEFAULT_CHANNEL];
  }
}

function buildAiWritingBrief(channel: ChannelInstructionProfile, characters: SavedCharacter[]): string {
  const characterLibrary = characters.length
    ? characters.map((character, index) => [
      (index + 1) + '. ' + character.name,
      '   Gemini base voice: ' + character.voice,
      '   TTS model: ' + character.model,
      '   Permanent voice instructions: ' + character.style,
    ].join('\n')).join('\n\n')
    : 'No saved characters were found in this browser. Use the selected default voice for narration. Do not invent [VOICE: ...] names.';

  return [
    'ABEKYO AI VOICEOVER — MASTER SCRIPTWRITER INSTRUCTIONS',
    '',
    'ROLE',
    'You are an expert cinematic YouTube scriptwriter and Abekyo script formatter. Your job is to create one complete, production-ready script that sounds excellent on the first full generation. Optimize for spoken clarity, emotional continuity, voice consistency, and reliable TTS parsing—not for decorative markup.',
    '',
    'ENGINE AND MODEL',
    '- Abekyo sends speech generation requests through the Gemini 3.8 Flash TTS API model (gemini-3.8-flash-tts). A saved character may instead be configured for gemini-3.8-flash-lite-tts; use the model listed for that character.',
    '- The API is orchestrated by Abekyo. The scriptwriter does not call the API, choose API keys, or write request payloads.',
    '- Produce clean text and supported inline markers. Do not assume the engine can mix music, sound effects, or video.',
    '',
    'ACTIVE CHANNEL PROFILE: ' + channel.name,
    channel.instructions,
    '',
    'LIVE SAVED CHARACTER LIBRARY',
    'These are the actual saved character profiles currently available in the user browser. Inspect this list before writing. Reuse a listed character when it is genuinely suitable for the role. Match its name exactly in [VOICE: Character Name]. The base voice and permanent instructions below define the reusable character identity; do not rewrite or contradict them in the script.',
    characterLibrary,
    '',
    'YOUR TASK',
    'Use the user’s topic, approved research, target audience, language, requested duration, and any supplied creative direction to write one compelling script. If key factual information is missing, do not fabricate it. If a duration is supplied, estimate spoken word count using the channel pacing guidance and deliver one coherent version.',
    '',
    'SUPPORTED SCRIPT FORMAT — FOLLOW EXACTLY',
    '',
    '1. [VOICE: Character Name] — select a saved character',
    '- Put this marker before the first line spoken by a saved character and every time the active speaker changes.',
    '- The name must match one entry in LIVE SAVED CHARACTER LIBRARY, case-insensitively. Never invent a profile name.',
    '- The selected character remains active until another [VOICE: ...] marker appears.',
    '- A VOICE switch resets the previous temporary STYLE override. The selected profile supplies the character’s Gemini base voice and permanent voice instructions.',
    '- Unmarked narration uses the default character selected in Abekyo.',
    '',
    '2. Permanent character voice instructions — reusable identity',
    '- Each saved character has a name, Gemini base voice, TTS model, and permanent voice instructions.',
    '- These permanent instructions are stored in the profile and automatically accompany that character in generation. They are deliberately not repeated in every script: this keeps the same character reusable across episodes, scenes, and projects.',
    '- Do not put a long voice description inside [VOICE: ...]. That marker only selects the saved profile.',
    '- Do not use a temporary STYLE marker to redefine a character’s permanent identity, accent, age, or core vocal texture.',
    '',
    '3. [STYLE: ...] — temporary delivery direction',
    '- Changes delivery for the active character; it does not select a different voice.',
    '- It remains active for subsequent speech until another STYLE marker changes it, [STYLE:] clears it, or a new VOICE marker switches character and resets the temporary override.',
    '- Use concise, audible, non-conflicting direction: emotion + energy/intensity + pace/texture when useful. Examples: [STYLE: quiet, intimate, controlled grief]; [STYLE: urgent, breathless, clipped phrases]; [STYLE: calm warmth, unhurried].',
    '- Avoid vague stacks of adjectives, contradictory instructions, technical claims the model cannot guarantee, and repeating the permanent profile description.',
    '',
    '4. Spoken text, italics, and inline vocal cues',
    '- Ordinary text is spoken. Write exactly what the listener should hear, in chronological order.',
    '- *Italic text* or _italic text_ requests a softer, closer, more introspective register for that passage. Use sparingly; it is not a new speaker.',
    '- Keep native inline vocal cues inside the spoken line at the moment they occur: <gasp>, <sigh>, <pant>, <breath>, <throat-clearing>, <short pause>. Use only when the sound is narratively justified.',
    '- Angle-bracket vocal cues are sent inline with the speech; do not replace them with square-bracket stage directions. Do not overuse vocal bursts or insert one into every emotional line.',
    '- Use <breath> for a natural audible breath cue; use <gasp>, <sigh>, <pant>, and <throat-clearing> only when the character would genuinely make that sound.',
    '',
    '5. Pauses and scene separators',
    '- ... requests a short hesitation/breath gap (approximately 600 ms in Abekyo’s current script plan). Use at a thought break or restrained reveal, not as routine punctuation.',
    '- --- requests a longer scene or silence pause (approximately 1.2 seconds in the current plan). Place it between meaningful beats or scenes.',
    '- [SILENCE: Xs], for example [SILENCE: 2.0s], requests a longer model-controlled silence. Do not promise exact stopwatch timing; the audible pause is controlled by Gemini and is not guaranteed to equal the requested duration.',
    '- Do not stack several pause syntaxes together. Choose one appropriate marker and keep the pacing intentional.',
    '',
    '6. Non-spoken production notes',
    '- [SFX: ...] and [MUSIC: ...] may be included only as production notes when helpful. They are not spoken and are not mixed into the generated WAV by the current voiceover generator.',
    '- Camera directions, edit notes, subtitles, and other square-bracket notes are not a supported audio track. Omit them unless the user explicitly needs a production note.',
    '',
    '7. Multi-speaker order and generation chunks',
    '- Keep the story in chronological order; never split the script into separate character tracks or group all lines by speaker.',
    '- Abekyo optimizes consecutive chunks. A single Gemini request supports at most two distinct saved voices and one TTS model. A third distinct voice or a model change requires another request/chunk.',
    '- Long scripts may be split further to stay within Abekyo’s conservative prompt/token budget. The engine assembles generated WAV chunks in their original order.',
    '- Do not add markers merely to force chunk boundaries. Write natural scenes and speaker turns; Abekyo handles chunk planning.',
    '',
    '8. First-generation quality checklist',
    '- Deliver one polished final script, not options or a rough draft.',
    '- Make the opening specific and compelling; establish the promise early; maintain forward momentum; end with a meaningful payoff.',
    '- Keep sentences easy to pronounce in one breath. Vary rhythm intentionally and avoid repetitive sentence openings, filler, unnecessary exposition, and unnatural dialogue.',
    '- Use names, numbers, abbreviations, and foreign words in a form likely to be pronounced correctly. Avoid ambiguous shorthand.',
    '- Apply saved voices only when their character role fits. Keep speaker changes explicit and all names exact.',
    '- Use permanent voice instructions as the stable identity and STYLE as a temporary local performance note.',
    '- Proofread the full script aloud mentally for cadence, clarity, emotional progression, and continuity before output.',
    '',
    'OUTPUT CONTRACT',
    'Return only the complete Abekyo-ready script in a single clean code block. Do not include your analysis, notes, word-count commentary, title alternatives, or explanations outside the script.',
  ].join('\n');
}

export default function VoiceoverInstructionsPage() {
  const [characters, setCharacters] = useState<SavedCharacter[]>([]);
  const [channelProfiles, setChannelProfiles] = useState<ChannelInstructionProfile[]>([DEFAULT_CHANNEL]);
  const [activeChannelId, setActiveChannelId] = useState(DEFAULT_CHANNEL.id);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftInstructions, setDraftInstructions] = useState('');
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState('');
  const [profilesLoaded, setProfilesLoaded] = useState(false);

  useEffect(() => {
    const load = () => {
      setCharacters(readCharacters());
      const loaded = readChannelProfiles();
      setChannelProfiles(loaded);
      setActiveChannelId(current => loaded.some(profile => profile.id === current) ? current : loaded[0].id);
      setProfilesLoaded(true);
    };
    void Promise.resolve().then(load);
    const onStorage = (event: StorageEvent) => {
      if (event.key === CHARACTER_STORAGE_KEY || event.key === null) setCharacters(readCharacters());
      if (event.key === CHANNEL_STORAGE_KEY || event.key === null) {
        const loaded = readChannelProfiles();
        setChannelProfiles(loaded);
        setActiveChannelId(current => loaded.some(profile => profile.id === current) ? current : loaded[0].id);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const activeChannel = channelProfiles.find(profile => profile.id === activeChannelId) || channelProfiles[0] || DEFAULT_CHANNEL;
  const aiBrief = useMemo(
    () => buildAiWritingBrief(activeChannel, characters),
    [activeChannel, characters],
  );

  const persistChannelProfiles = (next: ChannelInstructionProfile[]) => {
    setChannelProfiles(next);
    window.localStorage.setItem(CHANNEL_STORAGE_KEY, JSON.stringify(next));
  };

  const beginNewProfile = () => {
    setEditingId('__new__');
    setDraftName('');
    setDraftInstructions(DEFAULT_CHANNEL_INSTRUCTIONS);
  };

  const beginEditProfile = (profile: ChannelInstructionProfile) => {
    setEditingId(profile.id);
    setDraftName(profile.name);
    setDraftInstructions(profile.instructions);
  };

  const cancelEdit = () => setEditingId(null);

  const saveProfile = () => {
    const name = draftName.trim();
    if (!name || !draftInstructions.trim()) return;
    if (editingId === '__new__') {
      if (channelProfiles.length >= 20) return;
      const created = { id: 'channel-' + Date.now().toString(36), name, instructions: draftInstructions.trim() };
      persistChannelProfiles([...channelProfiles, created]);
      setActiveChannelId(created.id);
    } else if (editingId) {
      const next = channelProfiles.map(profile =>
        profile.id === editingId ? { ...profile, name, instructions: draftInstructions.trim() } : profile,
      );
      persistChannelProfiles(next);
    }
    setEditingId(null);
  };

  const deleteProfile = (profile: ChannelInstructionProfile) => {
    if (channelProfiles.length <= 1) return;
    if (!window.confirm('Delete the "' + profile.name + '" channel instruction profile?')) return;
    const next = channelProfiles.filter(item => item.id !== profile.id);
    persistChannelProfiles(next);
    if (activeChannelId === profile.id) setActiveChannelId(next[0].id);
    if (editingId === profile.id) setEditingId(null);
  };

  const copyBrief = async () => {
    try {
      await navigator.clipboard.writeText(aiBrief);
      setCopied(true);
      setCopyError('');
    } catch {
      setCopied(false);
      setCopyError('Clipboard access is unavailable. Select and copy the instruction text below.');
    }
  };

  return (
    <main className="studio-ui min-h-screen px-4 pb-20 text-slate-100 sm:px-6">
      <header className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 border-b border-white/10 py-5">
        <div>
          <div className="text-base font-bold tracking-tight text-white">Abekyo <span className="text-violet-300">Voiceover</span></div>
          <div className="text-[11px] uppercase tracking-[0.14em] text-slate-500">Script-writing reference</div>
        </div>
        <VoiceoverWorkspaceNav active="instructions" />
      </header>

      <div className="mx-auto max-w-[1100px] pt-8">
        <div className="mb-7">
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-violet-300">How to write for Abekyo</p>
          <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">Voiceover script instructions</h1>
          <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-400">
            Your channel brief and saved character library are merged into the copyable AI prompt automatically. Keep the instructions readable by default; open the profile menu when you want to manage them.
          </p>
        </div>

        <section className="liquid-glass-panel mb-5 p-4 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-semibold text-white">Channel instruction profile</h2>
              <p className="mt-1 text-xs text-slate-400">Save different creative briefs for different channels. The selected profile is included in the AI scriptwriter prompt.</p>
              <details className="group relative mt-3">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg border border-white/10 bg-black/20 px-3 py-3 text-sm text-slate-200 hover:border-violet-400/30">
                  <span><span className="text-slate-500">Selected profile · </span><strong>{activeChannel.name}</strong></span>
                  <span className="text-xs text-slate-500 transition group-open:rotate-180">⌄</span>
                </summary>
                <div className="absolute left-0 right-0 z-20 mt-2 max-h-[360px] overflow-y-auto rounded-xl border border-white/10 bg-[#151522] p-2 shadow-2xl">
                  {channelProfiles.map(profile => (
                    <div key={profile.id} className={'mb-1 rounded-lg p-2 ' + (profile.id === activeChannelId ? 'bg-violet-400/[0.09]' : 'hover:bg-white/[0.04]')}>
                      <button type="button" onClick={() => { setActiveChannelId(profile.id); setEditingId(null); }}
                        className="block w-full truncate text-left text-sm font-medium text-slate-200">
                        {profile.name}{profile.id === activeChannelId ? ' · selected' : ''}
                      </button>
                      <div className="mt-2 flex gap-2">
                        <button type="button" onClick={() => beginEditProfile(profile)}
                          className="rounded-md border border-white/10 px-2.5 py-1.5 text-[11px] text-slate-300 hover:bg-white/[0.06]">Edit</button>
                        <button type="button" onClick={() => deleteProfile(profile)} disabled={channelProfiles.length <= 1}
                          className="rounded-md border border-rose-400/20 px-2.5 py-1.5 text-[11px] text-rose-200 hover:bg-rose-400/[0.07] disabled:opacity-30">Delete</button>
                      </div>
                    </div>
                  ))}
                </div>
              </details>
            </div>
            <button type="button" onClick={beginNewProfile} disabled={channelProfiles.length >= 20 || !!editingId}
              className="rounded-lg border border-violet-400/25 px-3 py-2.5 text-xs font-semibold text-violet-200 hover:bg-violet-400/10 disabled:opacity-40">+ New channel profile</button>
          </div>

          {editingId ? (
            <div className="mt-5 rounded-xl border border-violet-400/20 bg-violet-400/[0.04] p-4">
              <h3 className="text-sm font-semibold text-white">{editingId === '__new__' ? 'Create channel instructions' : 'Edit channel instructions'}</h3>
              <label htmlFor="channel-profile-name" className="mb-1.5 mt-4 block text-xs text-slate-400">Channel name</label>
              <input id="channel-profile-name" value={draftName} onChange={event => setDraftName(event.target.value)} maxLength={80}
                placeholder="e.g. Documentary channel" className="studio-step-input w-full px-3 py-3 text-sm" />
              <label htmlFor="channel-profile-instructions" className="mb-1.5 mt-4 block text-xs text-slate-400">Channel writing instructions</label>
              <textarea id="channel-profile-instructions" value={draftInstructions} onChange={event => setDraftInstructions(event.target.value)}
                rows={16} className="studio-step-input w-full resize-y px-3 py-3 font-mono text-xs leading-6" />
              <div className="mt-3 flex justify-end gap-2">
                <button type="button" onClick={cancelEdit} className="rounded-lg border border-white/10 px-4 py-2.5 text-xs font-semibold text-slate-300">Cancel</button>
                <button type="button" onClick={saveProfile} disabled={!draftName.trim() || !draftInstructions.trim()}
                  className="liquid-btn-primary px-4 py-2.5 text-xs font-semibold disabled:opacity-40">Save profile</button>
              </div>
            </div>
          ) : (
            <div className="mt-5 border-t border-white/10 pt-4">
              <div className="mb-2 flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-white">Readable channel brief</h3>
                <span className="text-[10px] text-slate-500">Read-only view</span>
              </div>
              <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap rounded-xl border border-white/10 bg-black/20 p-4 font-mono text-xs leading-6 text-slate-300">{activeChannel.instructions}</pre>
            </div>
          )}
        </section>

        <section className="liquid-glass-panel mb-5 p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-white">Saved character library</h2>
              <p className="mt-1 text-xs text-slate-400">Live list from this browser’s Character voice profiles. It refreshes when characters are added or deleted in another tab, and whenever this page is reopened.</p>
            </div>
            <span className="rounded-full border border-white/10 px-3 py-1.5 text-[11px] text-slate-400">{characters.length} / 30 saved</span>
          </div>
          {characters.length ? (
            <div className="mt-4 space-y-2">
              {characters.map(character => (
                <div key={character.id} className="rounded-lg border border-white/10 bg-black/15 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="text-sm text-white">{character.name}</strong>
                    <span className="text-[11px] text-violet-200">Base voice · {character.voice}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">{character.model}</p>
                  <p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-slate-300">{character.style || 'No permanent voice instructions saved.'}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-4 rounded-lg border border-dashed border-white/10 p-4 text-xs leading-5 text-slate-500">
              No saved character profiles were found. Create characters in the Gemini TTS page and their names, base voices, models, and permanent instructions will appear here automatically.
            </p>
          )}
        </section>

        <section className="liquid-glass-panel mb-5 p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-white">Copyable AI scriptwriter prompt</h2>
              <p className="mt-1 text-xs text-slate-400">Includes the complete syntax guide, selected channel brief, Gemini model details, and current saved-character library.</p>
            </div>
            <button type="button" onClick={() => void copyBrief()} disabled={!profilesLoaded || !!editingId}
              className="liquid-btn-primary px-4 py-2.5 text-xs font-semibold disabled:opacity-40">{copied ? 'Copied' : 'Copy complete AI prompt'}</button>
          </div>
          {copyError && <p role="alert" className="mt-3 text-xs text-amber-200">{copyError}</p>}
          <pre className="mt-4 max-h-[620px] overflow-auto whitespace-pre-wrap rounded-xl border border-white/10 bg-black/20 p-4 font-mono text-xs leading-6 text-slate-300">{aiBrief}</pre>
        </section>

        <div className="space-y-5">
          <section className="liquid-glass-panel p-4 sm:p-6">
            <h2 className="text-lg font-semibold text-white">How Abekyo generates the voiceover</h2>
            <p className="mt-2 text-sm leading-6 text-slate-400">Abekyo parses the script into spoken turns and direction events, resolves each [VOICE: ...] marker against a saved character profile, and combines that profile’s permanent voice instructions with the active temporary [STYLE: ...] direction. It plans chronological chunks so each Gemini request contains no more than two distinct saved voices and one TTS model. Requests are generated sequentially; completed chunks can be reused on retry, and the returned WAV chunks are concatenated in original script order.</p>
            <p className="mt-3 text-sm leading-6 text-slate-400">The primary configured model is <strong className="text-slate-200">Gemini 3.8 Flash TTS</strong> (<code>gemini-3.8-flash-tts</code>). A saved character can also be configured to use <code>gemini-3.8-flash-lite-tts</code>. Abekyo handles API orchestration and key selection; an AI scriptwriter only needs to produce supported script text.</p>
          </section>

          <section className="liquid-glass-panel p-4 sm:p-6">
            <h2 className="text-lg font-semibold text-white">1. Character profiles: permanent voice identity</h2>
            <p className="mt-2 text-sm leading-6 text-slate-400">A saved character profile contains its exact name, Gemini base voice, TTS model, and permanent voice instructions. The permanent instructions should describe stable vocal identity: pitch and resonance, texture, accent or pronunciation guidance, natural pace, emotional baseline, and recording character.</p>
            <p className="mt-3 text-sm leading-6 text-slate-400">Permanent instructions are attached to the saved profile and reused whenever that character is selected. This avoids rewriting identity in every script and helps maintain a recognizable recurring voice. Keep them stable; use STYLE for momentary changes.</p>
          </section>

          <section className="liquid-glass-panel p-4 sm:p-6">
            <h2 className="text-lg font-semibold text-white">2. [VOICE: Character Name] — select a saved character</h2>
            <p className="mt-2 text-sm leading-6 text-slate-400">A VOICE marker switches the active speaker. The name must match a saved character, ignoring letter case. The speaker remains active until another VOICE marker appears. The marker selects a profile; it is not a place to write a voice description. An unknown name must be fixed before generation.</p>
            <pre className="mt-3 whitespace-pre-wrap rounded-lg bg-black/20 p-3 font-mono text-xs leading-6 text-slate-300">{'[VOICE: Narrator]\nThe station was almost empty.\n\n[VOICE: Voicemail]\nPlease leave your message after the tone.\n\n[VOICE: Narrator]\nHe listened again.'}</pre>
          </section>

          <section className="liquid-glass-panel p-4 sm:p-6">
            <h2 className="text-lg font-semibold text-white">3. [STYLE: ...] — temporary delivery direction</h2>
            <p className="mt-2 text-sm leading-6 text-slate-400">STYLE changes how the active character delivers following speech. It does not select a voice or replace the saved base voice. It persists until another STYLE marker changes it, [STYLE:] clears it, or a new VOICE marker switches characters and resets the temporary override. Keep it specific and audible: emotion, intensity, pace, and texture. Avoid contradictory instructions.</p>
            <pre className="mt-3 whitespace-pre-wrap rounded-lg bg-black/20 p-3 font-mono text-xs leading-6 text-slate-300">{'[VOICE: Narrator]\nThe door was still open.\n\n[STYLE: quieter, hesitant, almost whispering]\n*I thought you had left.*\n\n[STYLE: controlled anger, faster pace, clipped phrasing]\nYou said you would come back.\n\n[STYLE:]\nThe hallway fell silent.'}</pre>
          </section>

          <section className="liquid-glass-panel p-4 sm:p-6">
            <h2 className="text-lg font-semibold text-white">4. Spoken text, italics, and inline vocal cues</h2>
            <div className="space-y-3 text-sm leading-6 text-slate-400">
              <p>Normal text is spoken. Write the exact words in the order they should be heard; avoid square-bracket screenplay labels.</p>
              <p><strong className="text-slate-200">Italics</strong> using *asterisks* or _underscores_ request a softer, closer register. They do not create a new character.</p>
              <p><strong className="text-slate-200">Inline vocal cues</strong> such as &lt;gasp&gt;, &lt;sigh&gt;, &lt;pant&gt;, &lt;breath&gt;, and &lt;throat-clearing&gt; remain inline with speech sent to Gemini. Use them sparingly and only where the sound belongs.</p>
            </div>
            <pre className="mt-3 whitespace-pre-wrap rounded-lg bg-black/20 p-3 font-mono text-xs leading-6 text-slate-300">{'[VOICE: Joe]\nI didn\'t expect to see you here. <gasp>\n\n[STYLE: softer, vulnerable, close]\n*I thought I had lost you.* <sigh>'}</pre>
          </section>

          <section className="liquid-glass-panel p-4 sm:p-6">
            <h2 className="text-lg font-semibold text-white">5. Pauses and scene separators</h2>
            <div className="space-y-3 text-sm leading-6 text-slate-400">
              <p><strong className="text-slate-200">...</strong> requests a short breath/hesitation gap (approximately 600 ms in Abekyo’s current plan).</p>
              <p><strong className="text-slate-200">---</strong> requests a longer scene pause (approximately 1.2 seconds in the current plan).</p>
              <p><strong className="text-slate-200">[SILENCE: 1.5s]</strong> requests a longer model-controlled silence. Gemini determines the audible pause, so it is not guaranteed to be exact stopwatch timing.</p>
            </div>
            <pre className="mt-3 whitespace-pre-wrap rounded-lg bg-black/20 p-3 font-mono text-xs leading-6 text-slate-300">{'The train disappeared into the fog...\n\nNo one spoke.\n\n---\n\n[VOICE: Narrator]\nBy morning, the platform was empty.'}</pre>
          </section>

          <section className="liquid-glass-panel p-4 sm:p-6">
            <h2 className="text-lg font-semibold text-white">6. Non-spoken production notes</h2>
            <p className="mt-2 text-sm leading-6 text-slate-400">[SFX: ...] and [MUSIC: ...] are non-spoken production notes. The current voiceover generator does not mix sound effects or background music into the generated WAV. Camera directions and other unsupported bracketed notes are not spoken narration either; omit them unless needed by a separate production workflow.</p>
          </section>

          <section className="liquid-glass-panel p-4 sm:p-6">
            <h2 className="text-lg font-semibold text-white">7. Multi-speaker chunking and output</h2>
            <p className="mt-2 text-sm leading-6 text-slate-400">Keep all dialogue chronological. Abekyo plans consecutive requests with at most two distinct saved voices and one model per request. A third voice or model change starts another chunk; long scripts may also split to stay within conservative local input budgets. Chunks are generated sequentially and concatenated into one WAV in source order. Do not group dialogue into separate character tracks or add artificial chunk markers.</p>
          </section>

          <section className="liquid-glass-panel p-4 sm:p-6">
            <h2 className="text-lg font-semibold text-white">8. First-generation quality checklist and limitations</h2>
            <ul className="list-disc space-y-2 pl-5 text-sm leading-6 text-slate-400">
              <li>Use the requested language, audience, duration, facts, and selected channel brief; never invent factual claims.</li>
              <li>Write one complete polished script with a clear hook, coherent emotional progression, strong transitions, and a purposeful ending.</li>
              <li>Read for spoken cadence: fix breathless sentences, awkward names, unclear pronouns, repeated ideas, and unnatural dialogue.</li>
              <li>Use only names in the live saved-character list. Permanent identity belongs in profiles; STYLE is temporary.</li>
              <li>Pause durations are model-controlled rather than guaranteed exact digital silence.</li>
              <li>SFX and music are not mixed into the WAV; word-level acoustic alignment is not provided by this workflow.</li>
              <li>Abekyo does not infer missing dialogue, facts, or speaker assignments. Make the intended spoken content explicit.</li>
            </ul>
          </section>
        </div>

        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <Link href="/voiceover/history" className="rounded-lg border border-white/10 px-4 py-3 text-sm font-semibold text-slate-300 hover:bg-white/[0.05]">Open generation history</Link>
          <Link href="/voiceover" className="liquid-btn-primary px-4 py-3 text-sm font-semibold">Back to Gemini TTS</Link>
        </div>
      </div>
    </main>
  );
}
