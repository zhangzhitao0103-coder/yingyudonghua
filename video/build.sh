#!/usr/bin/env bash
# Full pipeline: narration -> frames -> audio -> final mp4
set -euo pipefail
cd "$(dirname "$0")"
python3 tools/tts.py                     # offline TTS (MeloTTS zh+en via sherpa-onnx) + timing.json
node tools/render.cjs --workers "${WORKERS:-4}"   # deterministic frame render -> build/video_silent.mp4 (+ build/sfx.json)
python3 tools/mix.py                     # music + sfx + narration -> build/mix.wav
python3 tools/srt.py                     # subtitles -> output/*.srt
mkdir -p output
ffmpeg -y -loglevel error -i build/video_silent.mp4 -i build/mix.wav \
  -af "loudnorm=I=-14:TP=-1.5:LRA=11" -c:v copy -c:a aac -b:a 192k -ar 48000 -movflags +faststart -shortest \
  -metadata title="英语时态的底层原理：时间 + 视角" output/tense-principles.mp4
echo "done: output/tense-principles.mp4"
