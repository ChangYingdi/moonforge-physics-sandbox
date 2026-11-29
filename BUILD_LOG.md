# 建造记录 BUILD_LOG

## 基本信息

- 作品：月球工坊 MOONFORGE（原创 2D 物理沙盒）
- 赏金：make.fun「Make the best physics sandbox game」，$100 USD，50 个名次分钱
- 赏金页：https://make.fun/bounty/best-physics-sandbox-game-20261129-0300
- 开放：2026-11-29 11:00 北京时间；截止：2026-11-30 11:00 北京时间
- 建造时间：2026-11-29（北京时间凌晨）
- 建造者：AI  coding-agent 会话（Muse 子代理，任务标签 bb2b71db）

## 官方要求（2026-11-29 从赏金页原文读取，非猜测）

- 桌面浏览器、纯静态文件、零网络请求、键盘鼠标游玩、原创完整
- 截图须展示：① 搭建中运动的场景 ② 结构/载具倒塌或飞行中
  ③ 建造/生成工具栏 ④ 玩家建造的可见成果
- 交付：自己的公开 GitHub 仓库（赏金开放后创建，OSI 认可许可证），
  根目录 `main.ts`（Node 22）、`vendor/makefun-game.ts`（kit 原样拷贝）、
  `game/`（`index.html` 入口及全部静态文件）、`screenshots/`（3–4 张真实渲染图）、
  AI 建造会话记录
- 奖金分配：$100 总额；第 1 名 $20、第 2 名 $11、第 3 名 $7、第 4 名 $5、
  第 5 名 $3、第 6–14 名各 $2、第 15–50 名各 $1
- 每天最多提交 10 次、总共 20 次；截止前最后一次提交为最终成绩

## 建造过程（按时间顺序）

1. 读赏金页全文，确认仓库结构、dossier 要求、截图数量（3–4 张）、离线要求。
2. 查 kit：`vendor/makefun-game.ts` 与 `main.ts` 模板取自公开仓库
   gusde2021/best-game-01（其 README 写明 vendor 是 kit 原样拷贝），
   用 Playwright 浏览器下载原字节（56,282 字节），导入验证通过；
   `main.ts` 的 caps 与 vendor 头部示例一致
   （text_max_bytes 163840、screenshots max 4 / max_bytes 262144、
   game_max_files 993、game_max_bytes 50331648）。
3. 写游戏本体：`game/index.html` + `game/style.css` + `game/main.js`
   （手写冲量物理引擎，约 850 行，零外部依赖）。
4. 拍真实截图：Playwright 自带 Chromium（本机自带 Chromium 被策略挡住，
   改装 Playwright chromium-1255），`?shot=1..4` 确定性定妆场景，
   4 张 PNG 各约 103–123 KiB，均 ≤ 256 KiB，零控制台报错。
5. 目视复检截图，发现并修复：
   - 塔高统计含气球/飞球虚高 → 只算结构件
   - 完整度按速度判导致倒塌中显示 0% → 只按翻倒角度判
   - 开场钢梁重叠、堆叠间距错误（行高应为 62+20=82）
   - 斜坡悬空 → 改跳板 + 支柱
6. 探针定位真 bug：5 层塔会自己散架。Node 探针（真实引擎 + DOM 桩）
   证实接触点选取逻辑错误（取了对角顶点当接触点，凭空造力矩），
   以及摩擦用了法向冲量前的旧速度。修复后 180 步塔纹丝不动
   （位置偏差 ≤3px，全部入睡），并补了“静止入睡”机制。
7. 交互自测（真实浏览器，18 项）：生成/抓手/陨石/爆炸/阵风/
   暂停/重力切换/挑战摆场/清屏/重置/键盘/60 FPS/零外部请求，
   全部 PASS；另测手机竖屏 390px 布局正常。
8. 生成 dossier：`MAKEFUN_OUTPUT_DIR=out node main.ts` 成功，
   dossier.json 648,136 字节，schema makefun/dossier/v1，封面 shot-01，
   源码文本 49,918 字节（上限 163,840），两次运行哈希一致。
   （注：后续每次改 game/ 后都要重新跑一遍再提交。）
9. 第二遍复检（通读 main.js 全文）：修陨石雨挑战墙层层叠穿（改为箱层 62 + 板层 20
   交替贴合）、高塔挑战木板悬空 28px、爆炸不炸醒睡着的物体、
   地球光晕描边用了残留颜色；复检后重新跑交互自测、重拍截图、重生成 dossier。

## 查库（提交前，2026-11-29）

搜“physics sandbox game browser ball box tower collapse gravity”，
主要同类：Tower Breaker（3D 砸楼）、vedssharma/physics-sandbox
（Three.js + cannon-es 三维游乐场）、Galaxy Chaos Sandbox（太空殖民地破坏）、
Gravity Well（3D 弹球池）、MuJoCo 果冻机器人、Matter.js 演示合集。
结论：没有雷同的 2D 手写引擎 + 月球基地 + 高塔/陨石雨/多米诺挑战组合；
本作未使用任何物理库、未复制任何商业游戏的美术/名字/玩法。

## 关于“AI 建造会话记录”

make.fun 要求附上建造本作的 AI 会话记录。本目录的建造由 Muse 子代理
会话完成（任务标签 bb2b71db，见上文过程记录）。
正式提交时，由提交人从主会话导出/附上对应记录即可；
本文件是建造过程的书面记录，不是伪造的会话文本。

## 待办（提交前需爹/主代理确认）

- [ ] 新建公开 GitHub 仓库并推送本目录（赏金开放后创建）
- [ ] 在 make.fun 提交页填仓库地址，并附上 AI 会话记录
- [ ] 领奖钱包地址：待定，需爹确认（只收款、永不签名）
