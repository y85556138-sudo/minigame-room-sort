# 疯狂收纳大师（Room Sort 分类收纳小游戏）

微信小游戏，原生 Canvas 2D 实现，零第三方依赖。**v4：海量关卡 + 真实音效 + 死关防护。**

## 玩法

散落的物品堆叠在一起，只有顶层无遮挡的物品可以点击：
- 点顶层物品 → 飞入底部暂存槽
- 暂存槽中同类物品凑够 3 个 → 自动收纳进对应箱子，得分 + 连击
- 暂存槽塞满且无法消除 → 失败
- 全部收纳完成 → 过关

## 关卡内容量（v4 扩容）

- **12 套美术主题 × 9 种玩法变体**，按章循环，108 章（1080 关）内组合不重复
- 主题：糖果厨房 / 森林集市 / 海底秘境 / 星际驿站 / 落日小镇 / 雪夜暖灯 / 樱花庭院 / 沙漠绿洲 / 霓虹都市 / 云端天空 / 熔岩火山 / 暮光城堡
- 变体：经典 / ❄️冰冻 / ⏰限时 / 👻幽灵搬家 / ❓翻牌谜题 / 🔒解锁寻宝 / 🔥疯狂仓库 / 🌪洗牌风暴 / ⚡连击狂热
- **章末 BOSS 关**（每逢 10 关）：物品量 +3 组、金币 x3、顶栏 👑 标识
- 难度公式随关数持续爬升（品类数 / 每品类组数 / 遮挡密度），300 关审计最大关 105 物品

## 死关防护（保证每关有解）

- 关卡生成后强制校验：每个品类物品数必须是 **3 的倍数**（否则永远凑不成一组），非 3 倍数自动修正
- 暂存槽容量恒为 7 ≥ 最坏持有 2+2+2，任何局面都有回旋空间
- 翻牌/挂锁/冰封只是增加点击次数，不改变可解性；幽灵/洗牌只移动位置不删除物品
- 审计脚本：`node -e` 跑 1~300 关全量校验，0 死关（见下方验证记录）

## 音效（v4：真实音频文件）

`audio/` 目录 11 个 WAV（共约 196KB，主包无压力），双通道播放：

- **自产合成**（`tools/gen_sfx.py` 生成，自有版权零风险）：match / coin / combo / win / lose / error / ice / ghost / flip / unlock —— 22050Hz 带 AD 包络、谐波、颤音、滑音的高保真短音效
- **Kenney CC0**（Interface Sounds pack，公有领域）：pick（rollover）
- 播放优先级：音频文件 → 失败自动回落 WebAudio/WX 合成；微信端用 InnerAudioContext，浏览器用 HTMLAudio
- 静音开关持久化（菜单内）

如需替换更多真实音效，CC0 来源：Kenney https://kenney.nl/assets （Interface/Sci-Fi 等音频包）、OpenGameArt Kenney 包（直链可用）、Mixkit（免费商用免署名）。

## 变现接入点

洗牌/提示（广告）、失败复活（广告）、插屏（过关间隔）——搜索 `showAd` 替换 `adunit-REPLACE-ME`。

## 目录结构

```
game.js              微信小游戏入口
game.json            小游戏配置（竖屏）
project.config.json  开发者工具项目配置（appid 待替换）
index.html           浏览器预览壳（?level=N 可直跳关卡调试）
js/config.js         品类/主题/变体/关卡生成/死关校验
js/platform.js       wx 与浏览器双环境适配层（画布/触摸/存储/双通道音效）
js/game.js           核心玩法 + 渲染
audio/               音效文件（CC0 + 自产）
tools/gen_sfx.py     音效合成脚本（可重新生成/调参）
```

## 本地预览

```bash
cd E:\minigame_room_sort
python -m http.server 8902 --bind 127.0.0.1
# 打开 http://127.0.0.1:8902/index.html
```

## 变现接入点（上线前必做）

1. `js/game.js` 中 `showAd()` 的 `adUnitId: 'adunit-REPLACE-ME'` 替换为微信后台申请的真实广告位 ID
2. 后台开通流量主（门槛已降到 100 UV），创建激励视频广告位拿 ID

## 上线清单

- [ ] 注册微信小游戏账号，拿到 AppID（认证费 30 元）
- [ ] `project.config.json` 中 `appid` 替换为真实 AppID
- [ ] 申请激励视频广告位 ID 并替换 `adunit-REPLACE-ME`
- [ ] 微信开发者工具导入项目，真机调试（触摸、emoji 渲染、音效、性能）
- [ ] 上传开发版 → 提交审核（签自审报告/著作权声明/代备案授权书三件套，无需软著）
- [ ] ICP 备案等待 7-20 工作日 → 审核通过后点发布

## 留存系统

- **每日签到**：当天首次打开弹签到卡，连签奖励递增（20→100），连签 7 天额外 +60 金币
- **连胜**：连续通关累积 🔥 计数，3 连胜起每关额外金币奖励
- **图鉴成就**：菜单内查看最高关卡/分数/星数/连胜/签到天数 + 8 品类收集进度
- **每日挑战**：菜单入口，按日期种子全服同题

## 验证记录（2026-12-13，v4）

- 3 个 JS `node --check` 全过
- **1~300 关全量死关审计：0 死关**（每品类恒为 3 倍数、槽容量 ≥7、最大关 105 物品）
- 音频文件 HTTP 200 全部可访问；Chrome 实测第 41 关（落日主题+❓翻牌物品）、第 20 关 BOSS（👑 标识+90 物品+冰封层）渲染正常

```
game.js              微信小游戏入口
game.json            小游戏配置（竖屏）
project.config.json  开发者工具项目配置（appid 待替换）
index.html           浏览器预览壳
js/config.js         品类/食材/关卡生成/每日挑战种子
js/platform.js       wx 与浏览器双环境适配层（画布/触摸/存储/音效）
js/game.js           核心玩法 + 渲染
```

## 素材与版权合规

**核心原则：零版权风险。**

- 物品图标：使用操作系统/微信内置 emoji 字体渲染，非第三方素材，无授权风险
- 背景、按钮、箱子、粒子：Canvas 代码绘制
- 音效：`audio/` 内 10 个为 `tools/gen_sfx.py` 程序化合成（自有版权）+ 1 个 Kenney CC0（Interface Sounds），见上方音效章节

如后续要替换为商业美术素材，推荐以下 **CC0 / 免费商用** 来源（可商用、无需署名，务必在素材目录留存授权截图）：

| 来源 | 协议 | 说明 |
|---|---|---|
| Kenney — https://kenney.nl/assets | CC0 1.0 | 全部素材公有领域，可商用、可改、免署名 |
| OpenGameArt Kenney 音频包（直链可下） | CC0 1.0 | https://opengameart.org/content/51-ui-sound-effects-buttons-switches-and-clicks 等 |
| itch.io CC0 区 — https://itch.io/game-assets/assets-cc0 | CC0 | 筛选 CC0 标签 |
| Mixkit — https://mixkit.co/free-sound-effects/ | Mixkit License | 免费商用免署名，不能单独分发 |
| Freesound — https://freesound.org | 混合 | 音效按 "0 (Public Domain)" 过滤 |

**避坑**：CC-BY 需署名；GPL/CC-BY-SA 有传染性，商业项目避开；本地下载的酷我等歌曲为版权内容，严禁用作游戏素材；国内上线还需自审素材内容合规。

## 验证记录（2026-12-13，v3）

- 3 个 JS 文件 `node --check` 全部通过
- 浏览器实测截图：签到弹窗→领取→第 1 关糖果主题（12 物品/道具栏/引导手指）；第 11 关森林主题+冰封物品覆盖层；第 21 关海底主题+限时倒计时条（180s 递减）；第 31 关星际暗色主题；物品点击入槽正常
- 调试参数：`index.html?level=N` 可直跳第 N 关（微信端忽略）
