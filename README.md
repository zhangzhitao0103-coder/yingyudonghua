# 英语时态的底层原理：时间 + 视角

一支约 3 分钟的三维动画教学视频（1920×1080 · 30fps · 中文配音 + 中英字幕）。

**成片：[`video/output/tense-principles.mp4`](video/output/tense-principles.mp4)** · 字幕：[`video/output/tense-principles.srt`](video/output/tense-principles.srt)

## 讲什么

同一个人（Tom）、同一个动作（昨晚 8:00–8:15 吃一个苹果），只移动“观察点”，就得到四种时态：

| 段落 | 观察点 R | 视角 | 例句 | Reichenbach 记法 |
|---|---|---|---|---|
| ① 一般过去时 | 过去（覆盖整个动作） | 整体：有头有尾 | Tom **ate** an apple last night. | E = R < S |
| ② 过去进行时 | 过去 8:05（动作内部） | 过程：看不到头尾 | At 8:05 last night, Tom **was eating** an apple. | R ⊂ E, R < S |
| ③ 现在完成时 | 现在 | 结果：盘里只剩果核 | I **have eaten** the apple. | E < R = S |
| ④ 过去完成时 | 过去 9:00（妈妈进门） | 结果：过去的过去 | When Mom came home, Tom **had eaten** the apple. | E < R < S |

结构：常见误区（“过去的事只能用一般过去时”）→ 建立 E / R / S 三个符号 → 四种看法逐一演示 → 四条时间轴叠放（橙色动作 E 始终不动，只有蓝色的眼睛 R 在动）→ 规律：**时态 = 时间（观察点在过去/现在） + 视角（整体/过程/结果）**。

可视化语言：
- **橙色条 E**：动作真正发生的时间（带流动纹理表示“进行”）
- **蓝色眼睛 + 光锥 + 观察窗 R**：说话者把目光投向哪里、框住多少
- **绿色旗子 S**：说话的此刻
- **舞台**：永远显示“眼睛看到的画面”——时钟、窗外昼夜、苹果被吃掉的程度都随观察点变化
- 完成时用“结果弧线”把动作连到观察点；进行时用“雾”遮住动作两端

理论参考：H. Reichenbach, *Elements of Symbolic Logic* (1947) 的 E/R/S 时间模型；B. Comrie, *Aspect* (1976) 的体貌（视角）理论。

## 如何重新生成

全部素材均由代码生成（三维场景、配音、配乐、音效），可完全复现：

```bash
cd video
npm install
pip install sherpa-onnx soundfile scipy numpy
# 下载离线配音模型（MeloTTS 中英混读）
curl -LO https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-melo-tts-zh_en.tar.bz2
tar xjf vits-melo-tts-zh_en.tar.bz2 && export MELO_DIR=$PWD/vits-melo-tts-zh_en
./build.sh
```

实时预览（无声）：`node tools/serve.cjs 8080`，然后打开 `http://localhost:8080/src/index.html?play`；`?t=60` 可定格到某一秒。

| 文件 | 作用 |
|---|---|
| `narration/script.json` | 旁白脚本（分段、分句） |
| `tools/tts.py` | 离线 TTS → `narration/audio/*.wav` 与总时间轴 `narration/timing.json` |
| `src/room.js` | 三维小剧场：Tom、妈妈、会被吃掉的苹果、时钟、昼夜窗户、门、台灯 |
| `src/timeline.js` | 三维时间轴：E 条、R 观察窗与眼睛、S 旗子、结果弧线 |
| `src/main.js` | 导演脚本：所有镜头、动画与字幕都是时间 t 的纯函数，按旁白时间对齐 |
| `tools/render.cjs` | 多进程无头 Chromium 逐帧渲染 → H.264 |
| `tools/mix.py` | 合成配乐与音效，按画面事件放置，旁白侧链压低音乐 |
