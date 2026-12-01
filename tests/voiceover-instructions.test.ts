import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const instructionsPage = readFileSync(
  path.join(process.cwd(), 'app/voiceover/instructions/page.tsx'),
  'utf8',
);

describe('Abekyo voiceover instructions: character-to-profile mapping', () => {
  it('distinguishes story character names from saved voice-profile aliases', () => {
    expect(instructionsPage).toContain('CHARACTER NAMES VS. SAVED VOICE-PROFILE NAMES');
    expect(instructionsPage).toContain('story character Noah (a young boy) may use saved profile Joe');
    expect(instructionsPage).toContain('every spoken reference to Noah remains Noah');
    expect(instructionsPage).toContain('The names below are VOICE-PROFILE ALIASES, not story character names.');
  });

  it('does not force an unsuitable saved profile and requests complete new profiles', () => {
    expect(instructionsPage).toContain('Do NOT force every role onto an existing saved profile.');
    expect(instructionsPage).toContain('recommended Gemini base voice');
    expect(instructionsPage).toContain('copy-ready permanent voice instructions');
    expect(instructionsPage).toContain('NEW CHARACTER PROFILES TO SAVE');
  });

  it('keeps permanent character identity separate from temporary scene delivery', () => {
    expect(instructionsPage).toContain('COMMON, STABLE voice identity');
    expect(instructionsPage).toContain('Do NOT put temporary emotion');
    expect(instructionsPage).toContain('A STYLE change creates a new dialogue/delivery turn, but DOES NOT automatically create a separate Gemini request or audio chunk.');
  });

  it('appends current mapping rules even when an older custom prompt is saved', () => {
    expect(instructionsPage).toContain('CURRENT CHARACTER-TO-VOICE RULES — AUTHORITATIVE OVERRIDE FOR THIS COPY');
    expect(instructionsPage).toContain('take priority over any older or contradictory character-matching wording');
    expect(instructionsPage).toContain('For formatting-only requests, preserve all spoken words exactly');
    expect(instructionsPage).toContain('Saved voice-profile alias: ');
    expect(instructionsPage).toContain('Use in script selector: [VOICE: ');
  });
});
