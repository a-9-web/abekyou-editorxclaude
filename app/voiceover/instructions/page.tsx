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

const CHARACTER_STORAGE_KEY = 'abekyo.voiceover.profiles.v1';
const PROMPT_STORAGE_KEY = 'abekyo.voiceover.ai-scriptwriter-prompt.v1';

const DEFAULT_AI_SCRIPTWRITER_INSTRUCTIONS = [
  'ABEKYO AI VOICEOVER — MASTER SCRIPTWRITER INSTRUCTIONS',
  '',
  'ROLE AND GOAL',
  'Act as an exceptional cinematic YouTube scriptwriter, dialogue writer, and Abekyo script formatter. Deliver one finished script that is ready for a high-quality first voiceover generation. Optimize for emotional clarity, natural spoken cadence, believable character performances, clean pronunciation, and reliable parsing. Do not produce a rough draft or several alternatives.',
  '',
  'CHANNEL AND EDITORIAL APPROACH',
  '- Write for a real human listener, not a reader. Use clear, vivid, conversational language and natural contractions where appropriate.',
  '- Open with a specific image, surprising fact, meaningful dilemma, or curiosity gap. Establish the central promise early without generic greetings, empty hype, or clickbait that the story cannot fulfill.',
  '- Build a deliberate progression: hook, context, development, escalation, revelation or payoff, and a memorable ending where the subject supports it.',
  '- Make every paragraph advance the story, explain something necessary, deepen emotion, or create a purposeful transition. Remove repetition, filler, generic motivational lines, and unnecessary exposition.',
  '- Prefer concrete details, active verbs, varied sentence lengths, and precise imagery. Avoid overusing rhetorical questions, clichés, and formulaic transitions.',
  '- Respect the requested audience, language, tone, subject, facts, and duration. User-provided creative direction takes priority over this general style.',
  '- Never invent real-world facts, statistics, quotations, sources, personal testimony, or events. Use only supplied or verified information; clearly flag an important factual gap rather than filling it with a guess.',
  '',
  'WRITE FOR VOICE, NOT THE PAGE',
  '- Write complete, speakable sentences. Break breathless sentences into natural thought units without making the narration choppy.',
  '- Read the script as if performing it. Fix awkward mouth-feel, alliteration that becomes a tongue-twister, unnatural word order, abrupt pronoun references, repeated sounds, and clumsy transitions.',
  '- Put emphasis in the wording and sentence structure first. Use punctuation and pauses only where a performer would genuinely need them.',
  '- Write names, dates, numbers, currencies, abbreviations, units, and foreign terms in a pronunciation-friendly form. Avoid ambiguous shorthand and dense clusters of numbers.',
  '- Use dialogue only when it adds immediacy, conflict, contrast, or character. Do not turn explanatory narration into unnecessary conversation.',
  '- Do not include markdown headings, shot lists, editing notes, subtitles, citations, parenthetical acting essays, or unsupported stage directions inside the script.',
  '',
  'DURATION AND PACING',
  '- When a target duration is supplied, estimate the spoken word count using roughly 125–150 words per minute as a starting point. Aim lower for intimate, reflective, suspenseful, or emotionally weighted delivery; aim higher only when the subject and voice naturally support it.',
  '- Treat the duration as a pacing target, not a reason to pad. Prefer a tight, complete script over repetitive filler.',
  '- Use short pauses for a meaningful hesitation or breath, and longer pauses only for a real scene transition, reveal, or emotional beat.',
  '- Do not place a pause marker after every sentence or paragraph. Let normal punctuation handle ordinary phrasing.',
  '',
  'CHARACTER MATCHING — CHECK THE LIVE LIBRARY BEFORE WRITING',
  '- First identify every distinct speaking role in the story, including the narrator, recurring characters, and meaningful one-time speakers.',
  '- Compare each role with the LIVE SAVED CHARACTER LIBRARY included after these instructions. Judge actual suitability: vocal presentation, perceived age range, resonance, texture, energy, accent/pronunciation needs, emotional range, and the role’s dramatic function. Do not select a character merely because the name or base voice sounds vaguely similar.',
  '- If a saved character is a genuinely good fit, reuse that exact saved profile name in [VOICE: Character Name]. Preserve that character’s permanent voice identity; do not rename, contradict, or rewrite it.',
  '- If no saved character is a good fit for a meaningful speaking role, propose a new character profile for the user to save. Do not force a mismatched existing voice and do not invent a [VOICE:] name without also supplying its complete save-ready profile details.',
  '- For every proposed new profile, provide: (1) exact profile name, (2) one recommended Gemini base voice chosen from the supported list, (3) model recommendation, normally gemini-3.8-flash-tts, and (4) a copy-ready permanent voice-instructions paragraph describing stable vocal identity, timbre/resonance, pitch range, accent/pronunciation guidance when appropriate, natural pace, emotional baseline, and recording character.',
  '- Permanent voice instructions must describe what should remain consistent across episodes and scenes. Do not put temporary emotions, scene-specific shouting, crying, whispering, or momentary delivery in the permanent profile.',
  '- In the script, use the exact proposed profile name in [VOICE: ...]. Clearly tell the user to save all proposed profiles with the supplied name, base voice, model, and instructions before pasting the script into Abekyo. This makes the script’s speaker markers resolve on its first generation.',
  '- Do not create needless profiles for tiny anonymous background utterances. Use an existing profile only when it is genuinely suitable; otherwise identify a sensible default-voice treatment for a trivial one-off line and explain that choice in the profile notes.',
  '- Never invent a saved profile that is not in the supplied library. If no character profiles exist, use the selected default voice for unassigned narration and propose profiles for distinct roles that need their own voice.',
  '',
  'PERMANENT CHARACTER IDENTITY VS TEMPORARY STYLE',
  '- A saved character profile stores its name, Gemini base voice, TTS model, and permanent voice instructions. Abekyo automatically applies those permanent instructions whenever [VOICE: Character Name] selects that profile.',
  '- Permanent voice instructions are intentionally kept in the profile rather than repeated in every script. This allows the same character to be reused consistently across scenes, episodes, and projects.',
  '- Use [STYLE: ...] only for local performance changes such as emotion, intensity, pace, intimacy, breathlessness, or restraint. Never use STYLE to redefine the character’s core identity, accent, or stable vocal texture.',
  '',
  'ABEKYO SCRIPT SYNTAX — FOLLOW EXACTLY',
  '',
  '1. [VOICE: Character Name] — select a saved character',
  '- Put this marker before the first line spoken by a character and whenever the active speaker changes.',
  '- The name must exactly match a saved character or a new profile proposed above (case-insensitive matching in Abekyo). The active speaker remains selected until another VOICE marker appears.',
  '- A VOICE switch resets the previous temporary STYLE override. Unmarked narration uses the character currently selected as the default in Abekyo.',
  '- The marker selects a saved profile; never put a voice description inside it.',
  '',
  '2. Permanent voice instructions — reusable character identity',
  '- Keep the stable character identity in the saved profile. It accompanies each selected character automatically.',
  '- Do not repeat permanent voice instructions on every dialogue line. The script should contain only speaker selection and the delivery changes needed for this particular scene.',
  '',
  '3. [STYLE: ...] — temporary delivery direction',
  '- STYLE changes how the active character performs subsequent speech; it does not select a voice or replace the permanent profile.',
  '- It remains active until another STYLE marker changes it, [STYLE:] clears it, or a new VOICE marker switches character and resets the previous temporary override.',
  '- Make each direction concise, specific, audible, and non-contradictory. Prefer a useful combination of emotion, intensity, and pace/texture, for example: [STYLE: restrained grief, quiet and intimate]; [STYLE: urgent, breathless, clipped phrasing]; [STYLE: calm warmth, unhurried].',
  '- Do not stack many vague adjectives, repeat the same STYLE before every line, or request impossible technical precision.',
  '',
  '4. Spoken text, italics, and inline vocal cues',
  '- Ordinary text is spoken. Write only the words the listener should hear, in exact chronological order.',
  '- *Italic text* or _italic text_ requests a softer, closer, introspective register for that passage. Use sparingly; italics do not select a character.',
  '- Native inline vocal cues stay inside spoken text at the point they occur: <gasp>, <sigh>, <pant>, <breath>, <throat-clearing>, and <short pause>.',
  '- Use a vocal cue only when the sound is genuinely part of the performance. Do not use square brackets for vocal actions and do not overuse breaths or gasps.',
  '',
  '5. Pauses and scene separators',
  '- ... requests a short hesitation/breath gap (approximately 600 ms in Abekyo’s current plan). Use selectively at a thought break or restrained reveal.',
  '- --- requests a longer scene pause (approximately 1.2 seconds in the current plan). Use between meaningful beats or scenes.',
  '- [SILENCE: Xs], such as [SILENCE: 2.0s], requests a longer model-controlled silence. Do not promise exact stopwatch timing; Gemini controls the audible pause.',
  '- Do not stack pause markers or use them as routine punctuation.',
  '',
  '6. Non-spoken production notes',
  '- [SFX: ...] and [MUSIC: ...] are optional non-spoken production notes. The current Abekyo voiceover generator does not mix sound effects or background music into the generated WAV.',
  '- Camera directions, edit notes, subtitle cues, and other unsupported bracketed notes are not audio tracks. Omit them from the voiceover script.',
  '',
  '7. Multi-speaker order and generation chunks',
  '- Keep all dialogue in story order. Never regroup lines into separate character tracks.',
  '- Each Gemini request can contain at most two distinct saved voices and one TTS model. A third distinct voice or a model change requires another consecutive chunk/request.',
  '- Abekyo plans chunks automatically, generates them sequentially, and assembles the WAV in original script order. Long scripts may also be split to stay within conservative input budgets.',
  '- Do not add artificial chunk markers or reorder the dialogue.',
  '',
  'FIRST-GENERATION QUALITY CONTROL',
  '- Before answering, silently check the story structure, factual integrity, emotional arc, character-role fit, voice consistency, pronunciation, sentence cadence, breath points, and ending.',
  '- Confirm every [VOICE: ...] marker has a corresponding saved profile or a complete new profile proposal above.',
  '- Confirm every proposed new profile is truly needed and has a supported base voice plus copy-ready permanent instructions.',
  '- Confirm STYLE is temporary and specific, permanent identity stays in the profile, vocal tags are justified, and pauses are not excessive.',
  '- Return one polished final version. Do not offer several alternatives, ask the user to retry, or leave placeholders.',
  '',
  'OUTPUT FORMAT',
  '- If all meaningful speaking roles fit saved characters, output only the final script in one clean code block.',
  '- If one or more meaningful roles need new profiles, first output a clearly separated section titled NEW CHARACTER PROFILES TO SAVE. For each profile include its exact name, recommended Gemini base voice, model, permanent voice instructions, and the role it covers. These instructions must be ready to paste into Abekyo’s Character voice form.',
  '- After the profile section, output the complete final script in one clean code block. Use the proposed profile names in the script. Tell the user briefly to save those profiles before generating; once saved, the script is ready for one generation.',
  '- Do not place profile descriptions, explanations, or other non-spoken notes inside the script code block.',
].join('\n');

const SUPPORTED_BASE_VOICES = [
  'Zephyr', 'Puck', 'Charon', 'Kore', 'Fenrir', 'Leda', 'Orus', 'Aoede',
  'Callirrhoe', 'Autonoe', 'Enceladus', 'Iapetus', 'Umbriel', 'Algieba',
  'Despina', 'Erinome', 'Algenib', 'Rasalgethi', 'Laomedeia', 'Achernar',
  'Alnilam', 'Schedar', 'Gacrux', 'Pulcherrima', 'Achird', 'Zubenelgenubi',
  'Vindemiatrix', 'Sadachbia', 'Sadaltager', 'Sulafat',
];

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

function readSavedPrompt(): string {
  try {
    const saved = window.localStorage.getItem(PROMPT_STORAGE_KEY);
    return saved?.trim() ? saved : DEFAULT_AI_SCRIPTWRITER_INSTRUCTIONS;
  } catch {
    return DEFAULT_AI_SCRIPTWRITER_INSTRUCTIONS;
  }
}

function buildAiWritingBrief(instructions: string, characters: SavedCharacter[]): string {
  const characterLibrary = characters.length
    ? characters.map((character, index) => [
      (index + 1) + '. ' + character.name,
      '   Gemini base voice: ' + character.voice,
      '   TTS model: ' + character.model,
      '   Permanent voice instructions: ' + (character.style || 'No permanent voice instructions saved.'),
    ].join('\n')).join('\n\n')
    : 'No saved characters were found in this browser. Use the selected default voice for unassigned narration. Propose save-ready profiles for meaningful distinct speaking roles that need their own voice.';

  return [
    instructions.trim(),
    '',
    'ABEKYO ENGINE DETAILS',
    '- Primary API model: Gemini 3.8 Flash TTS (gemini-3.8-flash-tts). Saved characters can use gemini-3.8-flash-lite-tts when their profile specifies it; preserve each saved profile’s configured model.',
    '- Supported Gemini base voice choices: ' + SUPPORTED_BASE_VOICES.join(', ') + '. Choose proposed profile voices only from this list.',
    '- Abekyo handles API orchestration, key selection, parsing, chunk planning, retries, WAV assembly, and playback. The scriptwriter only creates supported script text and character-profile recommendations.',
    '',
    'LIVE SAVED CHARACTER LIBRARY — CURRENT BROWSER PROFILES',
    'This list is read live from Abekyo’s saved Character voice profiles and is refreshed when profiles are added or deleted. Inspect it before writing and apply the character-matching rules above.',
    characterLibrary,
  ].join('\n');
}

export default function VoiceoverInstructionsPage() {
  const [characters, setCharacters] = useState<SavedCharacter[]>([]);
  const [baseInstructions, setBaseInstructions] = useState(DEFAULT_AI_SCRIPTWRITER_INSTRUCTIONS);
  const [draftInstructions, setDraftInstructions] = useState(DEFAULT_AI_SCRIPTWRITER_INSTRUCTIONS);
  const [isEditing, setIsEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const load = () => {
      setCharacters(readCharacters());
      const savedPrompt = readSavedPrompt();
      setBaseInstructions(savedPrompt);
      setDraftInstructions(savedPrompt);
      setLoaded(true);
    };
    void Promise.resolve().then(load);

    const onStorage = (event: StorageEvent) => {
      if (event.key === CHARACTER_STORAGE_KEY || event.key === null) {
        setCharacters(readCharacters());
      }
      if (event.key === PROMPT_STORAGE_KEY || event.key === null) {
        const savedPrompt = readSavedPrompt();
        setBaseInstructions(savedPrompt);
        if (!isEditing) setDraftInstructions(savedPrompt);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [isEditing]);

  const aiBrief = useMemo(
    () => buildAiWritingBrief(baseInstructions, characters),
    [baseInstructions, characters],
  );

  const beginEditing = () => {
    setDraftInstructions(baseInstructions);
    setSaveError('');
    setIsEditing(true);
  };

  const cancelEditing = () => {
    setDraftInstructions(baseInstructions);
    setSaveError('');
    setIsEditing(false);
  };

  const saveInstructions = () => {
    const next = draftInstructions.trim();
    if (!next) {
      setSaveError('Prompt instructions cannot be empty.');
      return;
    }
    try {
      window.localStorage.setItem(PROMPT_STORAGE_KEY, next);
      setBaseInstructions(next);
      setIsEditing(false);
      setSaveError('');
      setCopied(false);
    } catch {
      setSaveError('Could not save to this browser. Check local storage availability and try again.');
    }
  };

  const resetInstructions = () => {
    setDraftInstructions(DEFAULT_AI_SCRIPTWRITER_INSTRUCTIONS);
    try {
      window.localStorage.setItem(PROMPT_STORAGE_KEY, DEFAULT_AI_SCRIPTWRITER_INSTRUCTIONS);
      setBaseInstructions(DEFAULT_AI_SCRIPTWRITER_INSTRUCTIONS);
      setIsEditing(false);
      setSaveError('');
      setCopied(false);
    } catch {
      setSaveError('Could not reset the prompt in this browser.');
    }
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
          <div className="text-[11px] uppercase tracking-[0.14em] text-slate-500">AI scriptwriter prompt</div>
        </div>
        <VoiceoverWorkspaceNav active="instructions" />
      </header>

      <div className="mx-auto max-w-[1100px] pt-8">
        <div className="mb-7">
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-violet-300">Abekyo voiceover</p>
          <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">Copyable AI scriptwriter prompt</h1>
          <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-400">
            One complete prompt for writing a polished first-generation script. The current saved characters are automatically appended, so the AI can reuse good matches or prepare new character profiles for you to save.
          </p>
        </div>

        <section className="liquid-glass-panel p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-white">Copyable AI scriptwriter prompt</h2>
              <p className="mt-1 text-xs text-slate-400">
                {characters.length} saved character{characters.length === 1 ? '' : 's'} detected · saved prompt edits stay in this browser
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {!isEditing ? (
                <button type="button" onClick={beginEditing} disabled={!loaded}
                  className="rounded-lg border border-white/10 px-4 py-2.5 text-xs font-semibold text-slate-200 hover:bg-white/[0.06] disabled:opacity-40">
                  Edit prompt
                </button>
              ) : (
                <>
                  <button type="button" onClick={cancelEditing}
                    className="rounded-lg border border-white/10 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:bg-white/[0.06]">
                    Cancel
                  </button>
                  <button type="button" onClick={saveInstructions} disabled={!draftInstructions.trim()}
                    className="liquid-btn-primary px-4 py-2.5 text-xs font-semibold disabled:opacity-40">
                    Save prompt
                  </button>
                </>
              )}
              <button type="button" onClick={() => void copyBrief()} disabled={!loaded || isEditing}
                className="liquid-btn-primary px-4 py-2.5 text-xs font-semibold disabled:opacity-40">
                {copied ? 'Copied' : 'Copy complete AI prompt'}
              </button>
            </div>
          </div>

          {isEditing ? (
            <div className="mt-4">
              <p className="mb-3 text-xs leading-5 text-slate-400">
                Edit the reusable writing and Abekyo-formatting instructions below. The live saved-character list and engine details are appended automatically when you copy; they are not overwritten by this editor.
              </p>
              <textarea
                aria-label="AI scriptwriter prompt instructions"
                value={draftInstructions}
                onChange={event => setDraftInstructions(event.target.value)}
                rows={32}
                className="studio-step-input w-full resize-y px-4 py-3 font-mono text-xs leading-6"
              />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10px] text-slate-500">{draftInstructions.length.toLocaleString()} characters · maximum 30 saved characters are included automatically</span>
                <button type="button" onClick={resetInstructions}
                  className="text-xs font-medium text-rose-200 underline decoration-rose-200/30 underline-offset-4 hover:text-rose-100">
                  Reset to default prompt
                </button>
              </div>
            </div>
          ) : (
            <pre className="mt-4 max-h-[760px] overflow-auto whitespace-pre-wrap rounded-xl border border-white/10 bg-black/20 p-4 font-mono text-xs leading-6 text-slate-300">
              {loaded ? aiBrief : 'Loading saved characters and prompt…'}
            </pre>
          )}

          {copyError && <p role="alert" className="mt-3 text-xs text-amber-200">{copyError}</p>}
          {saveError && <p role="alert" className="mt-3 text-xs text-rose-200">{saveError}</p>}
          <p className="mt-4 text-[11px] leading-5 text-slate-500">
            Character profiles are read from the Gemini TTS page. When a role does not fit an existing saved character, the AI prompt asks for a save-ready profile name, Gemini base voice, model, and permanent voice instructions before the script that uses it.
          </p>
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
