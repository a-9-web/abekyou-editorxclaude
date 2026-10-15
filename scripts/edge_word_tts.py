"""Generate narration and per-word SRT from the SAME Edge-TTS stream.

The standard edge-tts 7.2+ CLI no longer exposes --words-in-cue and
defaults to SentenceBoundary. Use the library's explicit WordBoundary mode.

This script is invoked only by the localhost Next.js voice API.
"""
import argparse
import asyncio
from pathlib import Path


async def synthesize(text: str, voice: str, media_path: Path, subtitles_path: Path) -> None:
    import edge_tts  # Import only after argparse, so --help does not require installation.

    speech = edge_tts.Communicate(text, voice, boundary="WordBoundary")
    submaker = edge_tts.SubMaker()
    with media_path.open("wb") as audio:
        async for chunk in speech.stream():
            if chunk["type"] == "audio":
                audio.write(chunk["data"])
            elif chunk["type"] == "WordBoundary":
                submaker.feed(chunk)
    subtitles_path.write_text(submaker.get_srt(), encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description="Create Edge narration and exact word-boundary SRT")
    parser.add_argument("--voice", required=True)
    parser.add_argument("--text", required=True)
    parser.add_argument("--write-media", required=True)
    parser.add_argument("--write-subtitles", required=True)
    args = parser.parse_args()
    asyncio.run(synthesize(
        args.text, args.voice, Path(args.write_media), Path(args.write_subtitles),
    ))


if __name__ == "__main__":
    main()
