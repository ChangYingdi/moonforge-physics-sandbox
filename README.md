[![make.fun](https://make.fun/badge/best-physics-sandbox-game-20261129-0300.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300)
[![rank](https://make.fun/badge/best-physics-sandbox-game-20261129-0300/ChangYingdi/moonforge-physics-sandbox/rank.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300)
[![reward](https://make.fun/badge/best-physics-sandbox-game-20261129-0300/ChangYingdi/moonforge-physics-sandbox/reward.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300)

Built for the [make.fun physics sandbox bounty](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300).
# 月球工坊 MOONFORGE · 物理沙盒

原创 2D 物理沙盒游戏，参加 make.fun 赏金赛
「Make the best physics sandbox game」（奖金 $100 USD，50 个名次分钱）。
链接：https://make.fun/bounty/best-physics-sandbox-game-20261129-0300

## 游戏是什么

在月球上搭高塔、扛陨石雨的物理沙盒。手写刚体物理引擎
（圆 + 旋转矩形、SAT 碰撞、冲量 + 摩擦 + 恢复系数、静止入睡），
零外部依赖、零网络请求，离线可玩。

- **生成**：橡胶球、木箱、木板、钢梁、冰块（超滑）、气球（会飘）- **工具**：抓手（拖动/甩出）、陨石、爆炸、阵风、擦除
- **重力**：月球 1.62 / 地球 9.8 / 木星 24.8 / 零重力 / 反重力 + 强度滑杆
- **控制**：暂停、单步、慢动作、重置、清屏、音效（WebAudio 合成，无音频文件）
- **挑战**：🏗️ 高塔（堆到红线稳住 3 秒）/ ☄️ 陨石雨（顶住 10 颗）/ 🎲 多米诺
- **统计**：物体数、塔高（m）、结构完整度、FPS；键盘快捷键见页面底部

## 本地打开（两种都行）

```bash
# 1. 直接双击打开（纯静态，无模块，无需服务器）
open game/index.html

# 2. 或用自带静态服务器（Node 22+，标准库，无需安装）
node serve.ts 8127
# 打开 http://localhost:8127
```

桌面 Chrome + 手机浏览器都能玩（触摸 = 指针事件，工具栏自动换行）。

## 截图是怎么拍的（真实渲染，非合成）

```bash
node tools/shots.mjs
# 用 Playwright 自带 Chromium 打开 game/index.html?shot=1..4，
# 每个 ?shot=N 都是确定性定妆场景（种子固定、物理步数固定），
# 产物 screenshots/shot-01.png … shot-04.png，每张 ≤ 256 KiB。
```

| 截图 | 内容 |
|---|---|
| shot-01（封面） | 建造中：混合材料塔 + 飞球 + 气球，工具栏可见 |
| shot-02 | 陨石命中、高塔倒塌中、碎片飞散 |
| shot-03 | 零重力：气球/箱子/球悬在半空 + 阵风 |
| shot-04 | 成果：高塔越过红线 +「挑战完成」面板（塔高、完整度） |

## 生成提交包 dossier.json

```bash
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
# 产物：out/game/ + out/screenshots/ + out/dossier.json
# main.ts 用 vendor/makefun-game.ts（kit 原样拷贝，未改动）生成 dossier，
# 两次运行哈希一致（已验证）。
```

## 提交到 make.fun（一步一步）

1. 新建一个**公开 GitHub 仓库**（自己的账号），在赏金开放后创建，
   把本目录全部文件推上去（含 `main.ts`、`vendor/`、`game/`、`screenshots/`、`LICENSE` MIT）。
2. 打开赏金页 https://make.fun/bounty/best-physics-sandbox-game-20261129-0300 ，
   点提交，填 GitHub 仓库地址。
3. 按页面要求附上 AI 建造会话记录（见 `BUILD_LOG.md` 说明）。
4. 领奖钱包地址在提交/领奖时填（**待定，需爹确认**，只收款、永不签名）。
5. 截止：2026-11-30 11:00 北京时间（UTC 2026-11-30 03:00）。
   注意：每天最多提交 10 次、总共 20 次，以截止前最后一次提交为最终成绩。

## 仓库结构

```
main.ts                  提交入口：复制 game/ + screenshots/，写 dossier.json
vendor/makefun-game.ts   make.fun kit 原样拷贝（未改动）
game/index.html          游戏入口（桌面 Chrome 直接打开即玩）
game/style.css           样式（零外部依赖）
game/main.js             游戏本体：手写物理引擎 + 渲染 + 挑战 + 截图定妆
screenshots/shot-0{1..4}.png   真实渲染截图（每张 ≤ 256 KiB）
serve.ts                 本地静态服务器（Node 标准库）
tools/shots.mjs          截图脚本（Playwright Chromium）
LICENSE                  MIT（OSI 认可）
README.md                本文件
BUILD_LOG.md             建造记录与查库说明
```

## 与已有物理沙盒的区别（查库结论）

网上常见的同类作品是 3D（cannon-es / Three.js 游乐场）、
陨石砸楼（Tower Breaker）、3D 弹球池（Gravity Well）、
MuJoCo 果冻机器人、Matter.js 演示合集。
本作是 **2D 手写引擎 + 月球基地主题 + 挑战目标（高塔/陨石雨/多米诺）+
材料差异（钢重、冰滑、气球浮）+ 结构完整度评分**，
没有使用任何物理库，没有复制任何商业游戏。

## 备注

- 钱：赏金总额 $100 USD，50 个名次分钱（第 1 名 $20、第 2 名 $11、
  第 3 名 $7、第 4 名 $5、第 5 名 $3、第 6–14 名各 $2、第 15–50 名各 $1）。
- 构建环境：Node v24.22.1（要求 ≥22.18），截图用 Playwright Chromium 159。
