# Speech-provider shortlist: affordable YouTube narration (October 2026)

Production context: Windows ThinkPad L490, Intel 8th gen i7, 16GB RAM, no high-end NVIDIA GPU. Target: monetized, original YouTube videos.

## Priority order
1. Gemini 3.8 Flash or Flash-Lite TTS API. Both have a documented free tier (availability/quotas may vary), and support exact narration text, per-turn style, and point-in-time vocal tags. Server-side inference suits basic Windows laptops. Requires an API key distinct from consumer Gemini/ChatGPT subscriptions. Provider documentation: https://ai.google.dev/gemini-api/docs/speech-generation ; pricing: https://ai.google.dev/gemini-api/docs/pricing
2. Edge TTS. Fast and simple fallback with no separately paid API, but unofficial online service can change, with limited acting/emotion. Studio should preserve native 1.0x voice speed and independently add pauses.
3. Kokoro 82M. Apache 2.0 pretrained weights, compact and a potential CPU/offline fallback. Lower expressivity and slower inference can be acceptable for optional offline use. https://huggingface.co/hexgrad/Kokoro-82M

## Larger models
- Chatterbox by Resemble AI: MIT, 0.5B backbone, exaggeration/emotion slider; NVIDIA GPU generally preferred. CPU performance needs verification, not a good default on this machine. https://github.com/resemble-ai/chatterbox
- Fish Speech: current official Fish Audio Community License (2026-10-13) permits commercial use under USD $500k annual revenue with conditions, and prohibits certain third-party hosted TTS services without written agreement. Current S2-Pro recommends 24GB GPU although CPU options exist; Drama 3 requires much more NVIDIA GPU memory. Not practical local default. Source: https://github.com/fishaudio/fish-speech/blob/main/LICENSE ; https://github.com/fishaudio/fish-speech/blob/main/docs/en/install.md
- F5-TTS: MIT code, default model weights licensed CC-BY-NC (noncommercial). Not a suitable default for monetized YouTube without separately clearing commercial rights. https://github.com/SWivid/F5-TTS
- StyleTTS 2: complex setup and pretrained speaker licensing/consent concerns, plus GPL-dependent phonemizer in some inference paths. Not a priority for this laptop. https://github.com/yl4579/StyleTTS2

## Provider-neutral narration schema
Keep the user's full original script; split its exact text into numbered scene speech beats, each with separate delivery metadata:
- beatId, sceneId, text (verbatim spoken words)
- emotion, style, optional momentary event, ratePercent, pitchHz
- pauseBeforeMs, pauseAfterMs
- audio asset URL, measured audio duration, word boundaries
Only pass supported controls to each provider. Stage directions should not be read aloud.

Edge: text+pitch+rate; insert silence as an FFmpeg audio operation.
Gemini TTS: text+speech_metadata.style with provider-specific vocal tags.
Chatterbox: text, voice reference, CFG / exaggeration parameters when available.
Kokoro: text and voice, limited emotional variation.

Save per-beat results, allow auditioning and regenerating only selected beats.
Prioritize working MP4 export and project integrity before building more provider UI.
