"""Generate narration clips with the offline MeloTTS (zh+en) model via sherpa-onnx,
then compute the master timing file that drives the animation, audio mix and subtitles."""
import json, os, sys
import numpy as np, soundfile as sf, sherpa_onnx

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
MODEL = os.environ.get("MELO_DIR", "/tmp/claude-0/s/vits-melo-tts-zh_en")
GAP = 0.45  # silence between lines inside a segment

script = json.load(open(os.path.join(ROOT, "narration/script.json"), encoding="utf-8"))
out_dir = os.path.join(ROOT, "narration/audio"); os.makedirs(out_dir, exist_ok=True)
d = MODEL.rstrip("/") + "/"
tts = sherpa_onnx.OfflineTts(sherpa_onnx.OfflineTtsConfig(
    model=sherpa_onnx.OfflineTtsModelConfig(
        vits=sherpa_onnx.OfflineTtsVitsModelConfig(model=d+"model.onnx", lexicon=d+"lexicon.txt",
                                                    tokens=d+"tokens.txt", dict_dir=d+"dict"),
        num_threads=4),
    rule_fsts=d+"date.fst,"+d+"number.fst"))

def trim(x, sr, thr=0.01):
    idx = np.where(np.abs(x) > thr)[0]
    if len(idx) == 0: return x
    a = max(0, idx[0] - int(0.03*sr)); b = min(len(x), idx[-1] + int(0.08*sr))
    return x[a:b]

t = 0.0; timing = {"segments": [], "cues": {}}
speed = script["voice"]["speed"]
for seg in script["segments"]:
    s0 = t; t += seg["lead"]
    for i, ln in enumerate(seg["lines"]):
        t += ln.get("pre", 0)
        path = os.path.join(out_dir, ln["id"] + ".wav")
        if not os.path.exists(path) or "--force" in sys.argv:
            say = ln.get("say", ln["text"]).replace("：", "，").replace("；", "，")
            a = tts.generate(say, sid=script["voice"]["sid"], speed=ln.get("speed", speed))
            x = trim(np.array(a.samples, dtype=np.float32), a.sample_rate)
            x = x / (np.max(np.abs(x)) + 1e-9) * 0.89
            sf.write(path, x, a.sample_rate)
        info = sf.info(path); dur = info.frames / info.samplerate
        timing["cues"][ln["id"]] = {"start": round(t, 3), "end": round(t + dur, 3), "seg": seg["id"], "text": ln["text"]}
        t += dur + ln.get("post", 0) + (GAP if i < len(seg["lines"]) - 1 else 0)
    t += seg["tail"]
    timing["segments"].append({"id": seg["id"], "start": round(s0, 3), "end": round(t, 3)})
timing["duration"] = round(t, 3)
json.dump(timing, open(os.path.join(ROOT, "narration/timing.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
for s in timing["segments"]: print(f'{s["id"]:6s} {s["start"]:7.2f} → {s["end"]:7.2f}  ({s["end"]-s["start"]:.1f}s)')
print("total", timing["duration"])
