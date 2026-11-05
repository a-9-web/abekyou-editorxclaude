'use client';

import { useState } from 'react';
import Link from 'next/link';
import VoiceoverWorkspaceNav from '@/components/voiceover/VoiceoverWorkspaceNav';

const AI_WRITING_BRIEF = [
  'You are writing a narration and dialogue script for Abekyo AI Voiceover Generator.',
  '',
  'OUTPUT RULES',
  '- Output the complete script only. Do not add explanations, markdown code fences, or stage directions outside supported syntax.',
  '- Write spoken words as normal text, in the exact order they should be heard.',
  '- Use [VOICE: Character Name] before the first spoken line for each character and whenever the active speaker changes.',
  '- Character names must match saved Abekyo voice-profile names. Do not invent a profile name.',
  '- Unmarked narration uses the character currently selected as the default in Abekyo.',
  '- Use [STYLE: ...] only for temporary delivery changes. Do not repeat permanent vocal identity in every scene.',
  '- Use [STYLE:] to clear a temporary style override. A new [VOICE: ...] marker also resets the previous character temporary style.',
  '- Use *italic text* or _italic text_ when a line should be delivered in a softer, closer register.',
  '- Keep inline vocal cues such as <sigh>, <gasp>, <pant>, or <heavy breath> inside the spoken line where they should occur.',
  '- Use ... for a short breath pause and --- for a longer scene or silence pause.',
  '- [SILENCE: 1.5s] requests a longer pause, but the current Gemini pause is model-controlled and is not an exact stopwatch-length silence.',
  '- [SFX: ...] and [MUSIC: ...] are non-spoken production notes. They are not mixed into the generated voiceover.',
  '- Do not use square-bracket notes for ordinary prose. Square-bracket blocks are parsed as directions, not spoken words.',
  '',
  'CHARACTER CONSISTENCY',
  '- Each recurring character has a saved Abekyo profile containing a Gemini base voice and permanent voice direction.',
  '- Permanent direction belongs in the saved profile, not repeated in the script. It defines reusable vocal identity and default delivery across scenes and future scripts.',
  '- Temporary [STYLE: ...] markers should describe only what changes for this moment: emotion, intensity, pace, intimacy, energy, or situational delivery.',
  '- Keep each character dialogue clearly separated and preserve natural conversational turn order.',
  '- Every [VOICE: ...] name must have a matching saved profile before generation.',
  '',
  'CHUNKING',
  '- Abekyo automatically keeps dialogue in chronological order and optimizes the minimum number of consecutive Gemini requests.',
  '- A single Gemini request can include at most two different saved character voices and one Gemini TTS model.',
  '- A script can contain more than two characters overall; Abekyo creates additional chunks when a third distinct voice or a model change requires it.',
  '- Never rearrange dialogue into separate character tracks. Write the story in the order it should be heard.',
  '- Long scripts may be divided further to stay within Abekyo conservative per-request input budget.',
  '',
  'BEFORE FINALIZING',
  '- Verify every character name against the user saved profile list.',
  '- Keep [VOICE: ...] markers at each speaker change.',
  '- Keep permanent voice identity in the saved profile and only use [STYLE: ...] for local variations.',
  '- Preserve all spoken dialogue exactly and do not summarize or omit lines.',
].join('\n');

export default function VoiceoverInstructionsPage() {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState('');

  const copyBrief = async () => {
    try {
      await navigator.clipboard.writeText(AI_WRITING_BRIEF);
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
            This guide explains the exact script conventions, how saved character voices and temporary style directions interact, and how Abekyo arranges dialogue into Gemini requests. It is also written so you can give the included brief directly to an AI scriptwriter.
          </p>
        </div>

        <section className="liquid-glass-panel mb-5 p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-white">AI scriptwriter brief</h2>
              <p className="mt-1 text-xs text-slate-400">Copy this complete instruction block into the AI that will write your narration scripts.</p>
            </div>
            <button type="button" onClick={() => void copyBrief()} className="liquid-btn-primary px-4 py-2.5 text-xs font-semibold">
              {copied ? 'Copied' : 'Copy AI instructions'}
            </button>
          </div>
          {copyError && <p role="alert" className="mt-3 text-xs text-amber-200">{copyError}</p>}
          <pre className="mt-4 max-h-[560px] overflow-auto whitespace-pre-wrap rounded-xl border border-white/10 bg-black/20 p-4 font-mono text-xs leading-6 text-slate-300">{AI_WRITING_BRIEF}</pre>
        </section>

        <div className="space-y-5">
          <section className="liquid-glass-panel p-4 sm:p-6">
            <h2 className="text-lg font-semibold text-white">1. Character profiles: permanent voice identity</h2>
            <p className="mt-2 text-sm leading-6 text-slate-400">
              Create and save a character profile in the Character voice panel before using that character in a script. A profile stores its character name, Gemini model, Gemini prebuilt base voice, and a permanent voice direction.
            </p>
            <p className="mt-3 text-sm leading-6 text-slate-400">
              The permanent direction should describe what stays consistent every time the character speaks: vocal identity, natural pitch and resonance guidance, accent or pronunciation guidance, speaking pace, texture, emotional baseline, and recording character. Keep it reusable across scenes and projects.
            </p>
            <p className="mt-3 text-sm leading-6 text-slate-400">
              This is why permanent direction belongs in the saved profile instead of being repeated in every script. Abekyo automatically combines the saved permanent direction with any temporary [STYLE: ...] override for each dialogue turn. Reusing one profile keeps the character voice instructions consistent across scripts.
            </p>
            <div className="mt-4 rounded-lg border border-violet-400/20 bg-violet-400/[0.05] p-3 text-xs leading-5 text-violet-100">
              Example permanent profile direction: “Warm, restrained adult narrator; close-mic and dry; deliberate 0.9x pace; measured consonants; low-intensity emotional baseline; calm downward phrase endings.”
            </div>
          </section>

          <section className="liquid-glass-panel p-4 sm:p-6">
            <h2 className="text-lg font-semibold text-white">2. [VOICE: Character Name] — select a saved character</h2>
            <p className="mt-2 text-sm leading-6 text-slate-400">
              A [VOICE: ...] marker switches the active speaker for the dialogue that follows. The active character remains selected until another [VOICE: ...] marker appears. Names are matched to saved profiles without case sensitivity, but must refer to a real saved character.
            </p>
            <pre className="mt-3 whitespace-pre-wrap rounded-lg bg-black/20 p-3 font-mono text-xs leading-6 text-slate-300">{'[VOICE: Narrator]\nThe station was almost empty.\n\n[VOICE: Voicemail]\nPlease leave your message after the tone.\n\n[VOICE: Narrator]\nHe listened again.'}</pre>
            <p className="mt-3 text-sm leading-6 text-slate-400">
              Do not write the character&apos;s whole permanent voice description after [VOICE:]. The marker selects a saved profile; it is not itself a voice description. Missing names are rejected before Gemini receives a request.
            </p>
          </section>

          <section className="liquid-glass-panel p-4 sm:p-6">
            <h2 className="text-lg font-semibold text-white">3. [STYLE: ...] — temporary delivery direction</h2>
            <p className="mt-2 text-sm leading-6 text-slate-400">
              STYLE changes how the active character delivers following dialogue. It does not select a voice or replace the saved base voice. The direction remains active until another STYLE marker changes it, [STYLE:] clears it, or a new VOICE marker switches characters (which resets the previous character&apos;s temporary style).
            </p>
            <pre className="mt-3 whitespace-pre-wrap rounded-lg bg-black/20 p-3 font-mono text-xs leading-6 text-slate-300">{'[VOICE: Narrator]\nThe door was still open.\n\n[STYLE: quieter, hesitant, almost whispering]\n*I thought you had left.*\n\n[STYLE: controlled anger, faster pace, clipped phrasing]\nYou said you would come back.\n\n[STYLE:]\nThe hallway fell silent.'}</pre>
            <p className="mt-3 text-sm leading-6 text-slate-400">
              Use STYLE for moment-to-moment emotion and delivery: worried, urgent, amused, exhausted, intimate, restrained, louder, slower, or more breathless. Keep it specific and concise. The permanent profile remains the stable foundation.
            </p>
          </section>

          <section className="liquid-glass-panel p-4 sm:p-6">
            <h2 className="text-lg font-semibold text-white">4. Spoken text, italics, and inline vocal cues</h2>
            <div className="space-y-3 text-sm leading-6 text-slate-400">
              <p>Normal text is spoken. Keep dialogue in the order it should be heard and avoid putting explanations or screenplay labels in square brackets.</p>
              <p><strong className="text-slate-200">Italics</strong> using *asterisks* or _underscores_ request a softer, closer register for that text. They do not create a new character or voice.</p>
              <p><strong className="text-slate-200">Inline vocal cues</strong> such as &lt;sigh&gt;, &lt;gasp&gt;, &lt;pant&gt;, and &lt;heavy breath&gt; remain inside the spoken text sent to Gemini. They are excluded from the lexical word count, but are not removed from the audio request.</p>
            </div>
            <pre className="mt-3 whitespace-pre-wrap rounded-lg bg-black/20 p-3 font-mono text-xs leading-6 text-slate-300">{'[VOICE: Joe]\nI didn\'t expect to see you here. <gasp>\n\n[STYLE: softer, vulnerable, close]\n*I thought I had lost you.* <sigh>'}</pre>
          </section>

          <section className="liquid-glass-panel p-4 sm:p-6">
            <h2 className="text-lg font-semibold text-white">5. Pauses and scene separators</h2>
            <div className="space-y-3 text-sm leading-6 text-slate-400">
              <p><strong className="text-slate-200">...</strong> inserts a short breath-pause cue (currently represented as approximately 0.6 seconds in Abekyo&apos;s plan).</p>
              <p><strong className="text-slate-200">---</strong> inserts a longer pause cue (currently represented as 1.2 seconds).</p>
              <p><strong className="text-slate-200">[SILENCE: 1.5s]</strong> requests a longer silence cue. Gemini controls the audible pause; it is not guaranteed to be exactly 1.5 seconds.</p>
            </div>
            <pre className="mt-3 whitespace-pre-wrap rounded-lg bg-black/20 p-3 font-mono text-xs leading-6 text-slate-300">{'The train disappeared into the fog...\n\nNo one spoke.\n\n---\n\n[VOICE: Narrator]\nBy morning, the platform was empty.'}</pre>
          </section>

          <section className="liquid-glass-panel p-4 sm:p-6">
            <h2 className="text-lg font-semibold text-white">6. Non-spoken production notes</h2>
            <p className="mt-2 text-sm leading-6 text-slate-400">
              Square-bracket blocks are parsed as directions rather than ordinary spoken words. [SFX: ...] and [MUSIC: ...] can document intended production elements, but the current voiceover generator does not mix sound effects or background music into its generated WAV. Other unsupported square-bracket notes are also excluded from spoken narration.
            </p>
            <pre className="mt-3 whitespace-pre-wrap rounded-lg bg-black/20 p-3 font-mono text-xs leading-6 text-slate-300">{'[SFX: distant thunder]\n[MUSIC: low, tense ambient bed]\n[CAMERA: slow push-in]\n\nThe room began to shake.'}</pre>
            <p className="mt-3 text-xs leading-5 text-amber-200">These notes are not audio tracks. They are excluded from the spoken transcript in this generator.</p>
          </section>

          <section className="liquid-glass-panel p-4 sm:p-6">
            <h2 className="text-lg font-semibold text-white">7. How Abekyo arranges Gemini requests</h2>
            <p className="mt-2 text-sm leading-6 text-slate-400">
              Write the story in chronological order. Abekyo builds consecutive chunks and selects the minimum number of requests that satisfy its current constraints. Each request can contain at most two distinct saved voices and one Gemini TTS model. A third character or a model change starts another chunk. Long text may also be split to stay within the local safety budget.
            </p>
            <p className="mt-3 text-sm leading-6 text-slate-400">
              Gemini receives dialogue turns with speaker annotations and saved voice assignments. Abekyo generates each chunk sequentially, saves completed chunks for retry, and concatenates returned WAV audio in original script order.
            </p>
            <p className="mt-3 text-sm leading-6 text-slate-400">
              The current local safety budget is 24,000 prompt characters and an estimated 7,000 input tokens per request. These are Abekyo safeguards, not Google-published hard limits. Requests retain conservative key-pool pacing and can still be delayed by Google project quotas.
            </p>
          </section>

          <section className="liquid-glass-panel p-4 sm:p-6">
            <h2 className="text-lg font-semibold text-white">8. Current limitations to account for when writing</h2>
            <ul className="list-disc space-y-2 pl-5 text-sm leading-6 text-slate-400">
              <li>Every character named in [VOICE: ...] must already have a saved profile in the browser&apos;s Character voice panel.</li>
              <li>Each individual Gemini request uses one model. Profiles using different models cannot share a chunk.</li>
              <li>Pause cues are model-controlled; exact timed digital silence is not yet inserted at each in-script pause.</li>
              <li>SFX and music markers are notes only and are not mixed into the WAV.</li>
              <li>Gemini does not provide word-level acoustic alignment in this workflow, so exact word-by-word subtitle timings are unavailable.</li>
              <li>Write spoken dialogue explicitly. Abekyo does not infer missing lines, emotions, or voice assignments from screenplay context.</li>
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
