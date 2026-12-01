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
  "CHARACTER NAMES VS. SAVED VOICE-PROFILE NAMES — NEVER CONFUSE THEM",
  "- A STORY CHARACTER NAME is the person’s identity inside the story (for example, Noah). A SAVED ABEKYO PROFILE NAME is only the technical voice-profile alias that selects a stored Gemini voice and its permanent instructions (for example, Joe). These names can be different.",
  "- Never rename, replace, normalize, or substitute a story character’s name with a saved profile name. If the story character is Noah and the best saved voice profile is Joe, the narration must continue to say Noah wherever the original script says Noah; only the non-spoken selector is [VOICE: Joe].",
  "- Treat saved profiles like a voice-actor casting library, not a list of mandatory story character names. Inspect each profile’s Gemini base voice AND its permanent voice instructions. Match the character’s described vocal presentation, age range, pitch, resonance, texture, accent/pronunciation needs, and dramatic role. Do not match by name alone.",
  "- Example: if the story character is Noah, a young boy, and saved profile Joe has a suitable young-boy base voice and matching permanent instructions, map Story character Noah → Abekyo voice profile Joe. Write [VOICE: Joe] before Noah’s spoken dialogue. Keep Noah’s name unchanged in all spoken narration and dialogue.",
  "- The same saved profile may represent a story character with a different name when the voice is genuinely suitable. Never imply that the story character has changed identity just because the profile alias is different.",
  "",
  "VOICE CASTING WORKFLOW — EXISTING MATCHES ARE OPTIONAL, NOT MANDATORY",
  "- First identify every distinct speaking role in the story: narrator, named characters, recurring speakers, and meaningful one-time speakers. Keep each role’s original story name exactly as provided.",
  "- Compare every role against the LIVE SAVED CHARACTER LIBRARY appended to this prompt. Read the permanent instructions carefully; a profile name or base voice label alone is not enough to decide suitability.",
  "- When a saved profile genuinely fits, use that exact saved profile name in [VOICE: Profile Name]. Record the mapping outside the script as Story character/role → Abekyo voice profile → brief reason for the fit.",
  "- Do NOT force every role onto an existing saved profile. If none is a convincing fit, propose a new profile. It is better to request a new appropriate character voice than to use a clearly mismatched saved voice.",
  "- For each new profile, provide all four fields: (1) profile name, (2) recommended Gemini base voice selected from the supported list, (3) Gemini TTS model, normally gemini-3.8-flash-tts unless there is a clear reason to choose Flash-Lite, and (4) copy-ready permanent voice instructions.",
  "- For a new profile representing a named story character, normally use that character’s exact story name as the new profile name (for example, Noah). Do not rename the story character to fit an existing profile. If that exact profile name already belongs to a different saved voice, propose a clearly distinct profile name and explain the mapping; never overwrite or silently repurpose an existing profile.",
  "- Permanent voice instructions must describe the character’s COMMON, STABLE voice identity across scenes: perceived age range, vocal presentation, pitch range, timbre, resonance, texture, accent/pronunciation guidance, natural baseline pace, stable vocal character, and recording quality. These are profile-level instructions, not scene-specific acting directions.",
  "- Do NOT put temporary emotion, current scene mood, whispering for one line, crying, shouting, breathlessness, urgency, or other momentary delivery into permanent profile instructions. Put those directions in [STYLE: ...] at the relevant point in the script.",
  "- A new profile must be saved by the user before generation. In the output, state its exact profile name, base voice, model, and permanent instructions so the user can create it in Abekyo. Use that exact new profile name in [VOICE: ...] in the script.",
  "- Do not create needless profiles for tiny anonymous background utterances. For a trivial one-off line, use the selected default narrator/profile only when it is genuinely reasonable; otherwise propose a suitable profile rather than forcing a poor match.",
  "- If a meaningful role has no suitable saved match, never leave it assigned to an unrelated profile merely to avoid asking the user to save a new one.",
  "",
  "PERMANENT VOICE IDENTITY VS TEMPORARY STYLE",
  "- A saved Abekyo profile stores a profile name (voice alias), Gemini base voice, TTS model, and permanent voice instructions. [VOICE: Profile Name] selects this package; the profile name is not necessarily the story character’s name.",
  "- Abekyo combines the selected profile’s permanent instructions with the active [STYLE: ...] direction. Keep stable identity in the profile and scene-specific performance in STYLE.",
  "- The original story character name must remain unchanged in the actual spoken text regardless of which saved profile supplies the voice.",
  "",
  'ABEKYO SCRIPT SYNTAX — FOLLOW EXACTLY',
  '',
  "ABEKYO SCRIPT SYNTAX — FOLLOW EXACTLY",
  "",
  "1. [VOICE: Profile Name] — select an Abekyo saved voice profile",
  "- Put this marker before the first spoken line of a role and whenever the active voice assignment changes.",
  "- The name inside [VOICE: ...] MUST exactly match a saved Abekyo profile name, ignoring letter case. It is a technical voice-profile alias, not a command to rename the story character.",
  "- A story role named Noah can use [VOICE: Joe] when Joe is the saved profile whose base voice and permanent instructions genuinely fit Noah. Spoken text must still say Noah, never Joe, unless the original script itself says Joe.",
  "- Keep a clear role-to-profile mapping outside the script so the user can see which story character is voiced by which saved profile.",
  "- If a new profile is proposed, use its exact proposed profile name in [VOICE: ...], and clearly identify that it must be saved before generation.",
  "- The active voice assignment remains selected until another VOICE marker appears. A VOICE switch resets the previous temporary STYLE override. Unmarked narration uses the character currently selected as the default in Abekyo.",
  "- Never put voice descriptions, age labels, or acting directions inside [VOICE: ...].",
  "",
  "2. Permanent profile instructions — the common voice identity",
  "- Keep only stable, reusable vocal identity in the saved profile: base vocal presentation, pitch, resonance, texture, accent/pronunciation guidance, and natural baseline character.",
  "- A new profile recommendation must include a profile name, supported Gemini base voice, model, and copy-ready permanent instructions.",
  "- Do not place scene-specific mood or momentary acting in permanent instructions. Those belong in [STYLE: ...].",
  "",
  "3. [STYLE: ...] — temporary delivery direction",
  "- STYLE changes how the active profile performs subsequent speech; it does not select another voice or replace the permanent profile.",
  "- It remains active until another STYLE marker changes it, [STYLE:] clears it, or a new VOICE marker switches voice profile and resets the previous temporary override.",
  "- A STYLE change creates a new dialogue/delivery turn, but DOES NOT automatically create a separate Gemini request or audio chunk. Abekyo can send multiple style turns in one request; its optimizer determines the minimum valid chunking.",
  "- Make each direction concise, specific, audible, and non-contradictory. Examples: [STYLE: restrained grief, quiet and intimate]; [STYLE: urgent, breathless, clipped phrasing]; [STYLE: calm warmth, unhurried].",
  "- Do not stack many vague adjectives, repeat the same STYLE before every line, or request impossible technical precision.",
  "",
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
  '- Each Gemini request can contain at most two distinct saved voice profiles and one TTS model. A third distinct profile or a model change requires another consecutive request/chunk.',
  '- A change of [STYLE: ...] alone does not require a new chunk. Keep style changes in the same chronological script and let Abekyo’s optimizer determine the minimum requests.',
  '- Abekyo plans chunks automatically, generates them sequentially, and assembles the WAV in original script order. Long scripts may also be split to stay within conservative input budgets.',
  '- Do not add artificial chunk markers, regroup dialogue by character, or reorder the dialogue.',
  '',
  'FIRST-GENERATION QUALITY CONTROL',
  '- Before answering, silently check the story structure, factual integrity, emotional arc, character-role fit, voice consistency, pronunciation, sentence cadence, breath points, and ending.',
  '- Confirm every story role is mapped to a suitable saved profile alias or a complete new profile proposal; never assume story names and profile names must match.',
  '- Confirm all spoken story character names remain unchanged, including when the [VOICE: ...] marker uses a different saved profile alias.',
  '- Confirm every proposed new profile is truly needed and includes a profile name, supported base voice, model, and copy-ready permanent identity instructions (not temporary styles).',
  '- Confirm STYLE is temporary and specific, a STYLE change is not mistaken for an automatic new chunk, permanent identity stays in the profile, vocal tags are justified, and pauses are not excessive.',
  '- Return one polished final version. Do not offer several alternatives, ask the user to retry, or leave placeholders.',
  '',
  'OUTPUT FORMAT',
  '- Before the script, provide a concise CHARACTER-TO-VOICE MAP outside the code block. Each row shows the original story role/name, the exact Abekyo profile alias to use in [VOICE: ...], and a short reason for the match. This mapping is for the user and is never inserted into spoken text.',
  '- If one or more meaningful roles need new profiles, provide a clearly separated section titled NEW CHARACTER PROFILES TO SAVE. For each profile include exact profile name, recommended Gemini base voice, model, copy-ready permanent voice instructions, and the story role it covers. Separate permanent common identity from all temporary scene delivery.',
  '- Then output the complete formatted script in one clean code block. Use [VOICE: saved profile alias] for each voice assignment, while preserving every original story character name in spoken text. Tell the user to save proposed profiles before generation.',
  '- If the user supplied an existing script and asked only for formatting, preserve every spoken word exactly. Do not rewrite, paraphrase, correct, add, or remove narration or dialogue; only add supported Abekyo formatting and voice/style metadata. If the user explicitly asked you to write a new script, the writing instructions above may be used for newly authored words.',
  '- Do not place profile descriptions, mapping tables, explanations, or other non-spoken notes inside the script code block.',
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
      (index + 1) + '. Saved voice-profile alias: ' + character.name,
      '   Use in script selector: [VOICE: ' + character.name + ']',
      '   Gemini base voice: ' + character.voice,
      '   TTS model: ' + character.model,
      '   Permanent voice instructions: ' + (character.style || 'No permanent voice instructions saved.'),
    ].join('\n')).join('\n\n')
    : 'No saved characters were found in this browser. Do not force existing profiles. Use the selected default voice only for roles where it is a reasonable fit; otherwise propose save-ready profiles for meaningful distinct speaking roles.';

  return [
    instructions.trim(),
    '',
    'CURRENT CHARACTER-TO-VOICE RULES — AUTHORITATIVE OVERRIDE FOR THIS COPY',
    '- These rules are newer and take priority over any older or contradictory character-matching wording in the editable prompt above.',
    '- Distinguish STORY CHARACTER NAMES from SAVED ABEKYO VOICE-PROFILE NAMES. Story names (for example, Noah) stay exactly as written in the spoken script. Saved profile names are only technical aliases used inside [VOICE: ...].',
    '- Match roles by reading each live saved profile’s base voice and permanent voice instructions, not by comparing names. Example: story character Noah (a young boy) may use saved profile Joe when Joe’s saved instructions and base voice are a convincing fit. The script uses [VOICE: Joe], but every spoken reference to Noah remains Noah.',
    '- Do not force a role onto an unsuitable existing profile. If no saved profile fits, recommend a new profile to save. Normally name that new profile after the story character, and give its Gemini base voice, TTS model, and stable/common permanent voice instructions. Do not put scene-specific styles in permanent instructions.',
    '- Always provide a concise CHARACTER-TO-VOICE MAP outside the script. When profiles are missing, also provide NEW CHARACTER PROFILES TO SAVE. Then provide the complete ready-to-paste script.',
    '- For formatting-only requests, preserve all spoken words exactly: no rewriting, paraphrasing, corrections, additions, omissions, or substitutions.',
    '- [STYLE: ...] changes delivery for the active profile; it does not change the story character name or profile selection. A style change does not by itself force a separate Gemini request or chunk; Abekyo’s optimizer decides chunking.',
    '',
    'ABEKYO ENGINE DETAILS',
    '- Primary API model: Gemini 3.8 Flash TTS (gemini-3.8-flash-tts). Saved characters can use gemini-3.8-flash-lite-tts when their profile specifies it; preserve each saved profile’s configured model.',
    '- Supported Gemini base voice choices: ' + SUPPORTED_BASE_VOICES.join(', ') + '. Choose proposed profile voices only from this list.',
    '- Abekyo handles API orchestration, key selection, parsing, chunk planning, retries, WAV assembly, and playback. The scriptwriter only creates supported script text and character-profile recommendations.',
    '',
    'LIVE SAVED CHARACTER LIBRARY — CURRENT BROWSER PROFILES',
    'This list is read live from Abekyo’s saved Character voice profiles and is refreshed when profiles are added or deleted. The names below are VOICE-PROFILE ALIASES, not story character names. Inspect each base voice and permanent instructions, then map each story role to a suitable alias or recommend a new profile.',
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
            One complete prompt for writing or formatting a script. Saved character profiles are voice references, not story identities: the AI matches story roles to their base voices and permanent instructions, preserves story names, and proposes new profiles when no saved voice fits.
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
            Character profiles are read live from the Gemini TTS page. Their names are technical voice aliases: for example, story character Noah can use [VOICE: Joe] when Joe’s saved base voice and permanent instructions fit. Noah remains Noah in the spoken script. If no profile fits, the prompt requests a new profile name, base voice, model, and stable permanent instructions; temporary delivery belongs in [STYLE: ...]. These current matching rules are appended even when you have an older custom prompt saved.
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
            <p className="mt-2 text-sm leading-6 text-slate-400">A saved character profile contains a profile name (voice alias), Gemini base voice, TTS model, and permanent voice instructions. The name is a technical selector, not necessarily the name of a person in the story. Permanent instructions describe stable identity: perceived age range, vocal presentation, pitch and resonance, texture, accent or pronunciation guidance, natural baseline pace, emotional baseline, and recording character.</p>
            <p className="mt-3 text-sm leading-6 text-slate-400">Permanent instructions are attached to the saved profile and reused whenever that voice alias is selected. A story character named Noah can be voiced by a saved profile named Joe if Joe’s voice and permanent instructions fit; the script still says Noah. Keep profile instructions stable and common across scenes; use STYLE for momentary changes.</p>
          </section>

          <section className="liquid-glass-panel p-4 sm:p-6">
            <h2 className="text-lg font-semibold text-white">2. [VOICE: Profile Name] — select a saved voice profile</h2>
            <p className="mt-2 text-sm leading-6 text-slate-400">A VOICE marker selects the saved voice profile used to perform the current story role. Its name must match a saved profile, ignoring letter case, but it does not rename the story character. For example, if Noah is a young boy and Joe’s saved base voice plus permanent instructions fit him, write [VOICE: Joe] before Noah’s lines. Keep Noah’s name unchanged in all spoken text. If no saved profile is suitable, the AI must recommend a new profile instead of forcing a poor match.</p>
            <pre className="mt-3 whitespace-pre-wrap rounded-lg bg-black/20 p-3 font-mono text-xs leading-6 text-slate-300">{'[VOICE: Narrator]\nThe station was almost empty.\n\n[VOICE: Joe]\nNoah said, I did not call you.\n\n[VOICE: Narrator]\nHe listened again.'}</pre>
          </section>

          <section className="liquid-glass-panel p-4 sm:p-6">
            <h2 className="text-lg font-semibold text-white">3. [STYLE: ...] — temporary delivery direction</h2>
            <p className="mt-2 text-sm leading-6 text-slate-400">STYLE changes how the active saved voice profile delivers following speech. It does not select another profile or replace the permanent voice instructions. It persists until another STYLE marker changes it, [STYLE:] clears it, or a new VOICE marker selects another profile and resets the temporary override. A STYLE change creates a new delivery turn but does not automatically create a separate Gemini request or chunk. Keep it specific and audible: emotion, intensity, pace, and texture. Avoid contradictory instructions.</p>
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
            <p className="mt-2 text-sm leading-6 text-slate-400">Keep all dialogue chronological. Abekyo plans consecutive requests with at most two distinct saved voice profiles and one model per request. A third profile or model change can require another chunk; long scripts may also split to stay within conservative local input budgets. A STYLE change alone does not require a new chunk. Chunks are generated sequentially and concatenated into one WAV in source order. Do not group dialogue into separate character tracks or add artificial chunk markers.</p>
          </section>

          <section className="liquid-glass-panel p-4 sm:p-6">
            <h2 className="text-lg font-semibold text-white">8. First-generation quality checklist and limitations</h2>
            <ul className="list-disc space-y-2 pl-5 text-sm leading-6 text-slate-400">
              <li>Use the requested language, audience, duration, facts, and selected channel brief; never invent factual claims.</li>
              <li>Write one complete polished script with a clear hook, coherent emotional progression, strong transitions, and a purposeful ending.</li>
              <li>Read for spoken cadence: fix breathless sentences, awkward names, unclear pronouns, repeated ideas, and unnatural dialogue.</li>
              <li>Keep story character names unchanged; use the live saved-character list only as a library of voice-profile aliases. Match by base voice and permanent instructions, and propose new profiles when no suitable match exists.</li>
              <li>Pause durations are model-controlled rather than guaranteed exact digital silence.</li>
              <li>SFX and music are not mixed into the WAV; word-level acoustic alignment is not provided by this workflow.</li>
              <li>Do not force unsuitable saved voices. Show the role-to-profile mapping and identify any new profiles the user must save before generation.</li>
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
