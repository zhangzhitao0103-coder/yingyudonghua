"""Export narration cues as an .srt subtitle file."""
import json, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
t = json.load(open(os.path.join(ROOT, 'narration/timing.json'), encoding='utf-8'))
def ts(s): h, r = divmod(s, 3600); m, r = divmod(r, 60); return f"{int(h):02}:{int(m):02}:{int(r):02},{int(round((r - int(r)) * 1000)):03}"
out = [f"{i}\n{ts(c['start'])} --> {ts(c['end'] + .3)}\n{c['text']}\n" for i, c in enumerate(t['cues'].values(), 1)]
os.makedirs(os.path.join(ROOT, 'output'), exist_ok=True)
open(os.path.join(ROOT, 'output/tense-principles.srt'), 'w', encoding='utf-8').write('\n'.join(out))
print(len(out), 'cues')
