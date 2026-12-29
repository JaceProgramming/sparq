# Sparq

[English](../../README.md) · [한국어](README.ko.md) · [日本語](README.ja.md) · **简体中文**

[![check](https://github.com/JaceProgramming/sparq/actions/workflows/check.yml/badge.svg)](https://github.com/JaceProgramming/sparq/actions/workflows/check.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](../../LICENSE)
[![Node 24+](https://img.shields.io/badge/node-24%2B-339933?logo=nodedotjs&logoColor=white)](../../package.json)
[![Live demo](https://img.shields.io/badge/live%20demo-trysparq.pages.dev-0b7285.svg)](https://trysparq.pages.dev)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-8250df.svg)](../../.github/CONTRIBUTING.md)

一个用来练习英语论证的苏格拉底式陪练。你就一个论题用英语为自己的立场辩护，考官每次只问一个
问题，沿着你的立场一路追问。考官不夸奖，不替你回答，你回避的问题会再问一遍。这些规则不是写在
提示词里的请求，而是由代码强制执行、由评测来衡量。

**[打开在线演示](https://trysparq.pages.dev)**：无需安装，无需密钥，在浏览器里直接运行。

![Sparq 三轮对话演示。学习者利用另一条回答中的细节，把“节省了很多时间”改为“等待时间从 10 分钟缩短到 30 秒”，再对比修改前后的回答。](img/demo.gif)

没有 API 密钥也可以试用。默认的考官是在浏览器里运行的替身，不调用任何模型。在线演示里只有
这个替身。要让真实模型担任
考官，请使用你自己的 Gemini API 密钥，在自己的电脑上运行。

## 有什么不同

让聊天模型来当家教，它往往会鼓励你、附和你、替你把答案补完。Sparq 的做法是让它做不到这些。

| 充当家教的聊天模型 | Sparq |
|---|---|
| 每次回答后都说 "Great point!" | 不夸奖。表示认可、赞同或感谢的句子会被代码里的检查拦下。 |
| 你一犹豫，它就替你把答案说完 | 不替你回答。你卡住时，它把问题缩小：先是二选一，然后给出句子的开头。 |
| 你回避问题，它就往下走 | 你回避的问题会再问一遍。 |
| 下一步问什么由模型决定 | 由代码里的状态机选出下一步。模型只负责把它写成一句话。 |
| 规则写在提示词里，模型不一定遵守 | 规则是带单元测试的代码，并由有脚本的评测来衡量是否守住。 |

## 界面

| 首页 | 回合设置 |
|---|---|
| ![首页：今天的论题和五种练习模式](img/home.png) | ![回合设置：模式、论题、难度、轮数、文字或语音](img/setup.png) |

| 报告 | 深色主题 |
|---|---|
| ![报告：一个要练习的点、它出自哪一轮，以及第二次回答的草稿](img/report.png) | ![深色主题下的回合界面](img/round-dark.png) |

<p align="center"><img src="img/round-mobile.png" width="300" alt="手机上的回合界面"></p>

所有图片都是 `npm run web:dev` 下替身考官的界面，最上面的动图是在线演示里的同一个替身。图中的句子
都是为截图而写的。

- **五种模式。** Conversation、Debate、带听众提问的 Speech、Simulation（角色扮演），以及由六个
  任务组成的 Level Test。
- **120 个论题**，分布在十二个领域，也可以自己写一句话。
- **每个回合之后有一份报告。** 它挑出一个要练习的点，指出它出自哪一轮，让你写下或录下第二次
  回答，并与第一次对比。
- 选择练习目标和工作场景，记录保留期间可在第 1、3、7 和 30 天复习。Progress 汇总重复使用的表达并对比首次回答。只有选中的练习录音会随回合保存在浏览器中，导出文件不含录音。
- **History 和 Progress** 只保存在你的浏览器里，不会上传到任何地方。可以在 Settings 中导出文件，
  再在另一台设备上导入。
- 使用真实模型时可以进行**语音回合**：你说的话送去实时转写，考官的句子会朗读出来。

Level Test 用未经校准的练习分段来描述回答的结构。不对发音和 CEFR 等级评分。

## 快速开始：免费，无需密钥

需要 Node 24 或更高版本。TypeScript 直接运行，没有构建步骤。npm 脚本使用 POSIX shell 语法，
在 Windows 上请使用 WSL。

```sh
git clone https://github.com/JaceProgramming/sparq.git
cd sparq
npm install
npm run web:dev          # 然后打开 http://localhost:3000
```

这就是替身考官。它用简单的词语规则读你的回答，提出框架里固定的问题，界面上也是这样写的。
它不花钱，也不向外发送任何内容。状态机和发言规则与真实的完全相同。

## 使用真实模型：你自己的密钥

真实的考官用你的密钥，在你的电脑上调用 Gemini API。

1. 在 <https://aistudio.google.com/apikey> 创建密钥。请使用已开启计费的项目的密钥
   （见[你的密钥、你的费用、你的话](#你的密钥你的费用你的话)）。
2. 把密钥放进 shell 的环境并检查：

```sh
export GEMINI_API_KEY="your-key"
npm run doctor           # 免费：检查密钥以及能否访问模型
```

3. 开始一个回合。下面两条命令都会调用 API 并产生费用：

```sh
npm run web:live         # 由模型担任考官的界面，http://127.0.0.1:3100
npm run spar -- "Remote work makes teams less creative." --turns 10 --debug
```

代码从不读取密钥，由 Google SDK 在环境中找到它。如果同时设置了 `GOOGLE_API_KEY`，SDK 会用它
而不是 `GEMINI_API_KEY`。

`web:live` 可以进行语音回合：在回合设置里选择 Voice，允许使用麦克风，然后开口说。`spar` 是
终端里的同一个考官。在终端会话中，`/debug` 切换每一轮的跟踪信息，`/quit` 提前结束。会话保存在
`sessions/`，git 会忽略这个文件夹。

## 你的密钥、你的费用、你的话

在带着密钥运行任何东西之前，请先读这一节。

- **密钥只在你的电脑上。** 它只存在于服务器进程的环境中，不会发送到浏览器。语音回合中，服务器
  为每次连接生成一个短期密钥：只能用一次，必须在一分钟内打开，并且锁定在转写模型上。
- **不要提交密钥。** 不要把它写进这个仓库的任何文件。`.gitignore` 排除了常见的密钥文件名，
  但受支持的方式是环境变量。
- **`web:live` 没有登录。** 它之所以安全，是因为只监听 127.0.0.1，并且拒绝来自其他网站页面的
  请求。不要用别的主机名启动它，不要把它放在隧道或反向代理后面，也不要部署它。任何能访问到它的
  人都在花你的密钥的钱。
- **请求限制不是费用上限。** 真实模型的路由每分钟最多 60 次、每小时最多 360 次调用。请在你的
  Google Cloud 项目上设置预算和提醒。
- **使用已开启计费的项目。** 在 Gemini API 的免费层级，Google 可能会用你发送的内容改进其产品；
  付费层级则不会。在真实模型的回合中，你说的话会发送给 Google；在语音回合中，你的声音也会。
- **回合以明文保存在浏览器里。** 完成的回合保存在该浏览器配置文件的本地存储中，使用同一配置
  文件的人都能读到。单个回合在它的报告里删除，全部回合在 Settings 里删除。
- **以下命令收费：** `npm run web:live`、`npm run spar`、`npm run voice:sample`、
  `npm run eval:judge-check`、`npm run eval:pilot` 和 `npm run eval`。`package.json` 里的其他命令
  都是免费的，并且不联网。

完整说明在 `docs/SECURITY_PRIVACY.md`（韩语）。如需报告安全问题，请使用仓库的 Security 选项卡
（"Report a vulnerability"），不要开公开的 issue。哪些情况属于安全问题，见
[SECURITY.md](../../.github/SECURITY.md)（英语）。

## 一轮是怎样进行的

```text
your turn ──> observer (model)    reports facts: answered? stuck? vague terms? contradiction?
          ──> reducer  (code)     picks the next move from those facts and the claim ledger
          ──> writer   (model)    words that one move as a single question
          ──> guards   (code)     25 words, one question, no praise, no opinion;
                                  fix in code -> one rewrite -> fixed fallback line
```

模型从不决定接下来发生什么，对说出口的话也没有最终决定权。`src/harness/reducer.ts` 是状态机
（锁定主张 → 追问定义 → 深挖假设 → 用反例检验 → 综合；遇到回避、反问、重复和卡住时有插入的
招式）。`src/harness/guards.ts` 是发言检查。两者都是带单元测试的普通代码。

## 目前的进展

- 文字框架、评测和界面都通过了离线检查（`npm run check`）。
- 还没有用真实模型测过基线。评测的数字、一个回合的费用、语音回合的延迟，全部未测量。
- 真实模型的考官和语音层已经做好，并用替身测试过。它们还没有在真实 API 上做过带测量的运行。

工作的先后顺序在 `docs/ROADMAP.md`（韩语）。

## 检查

```sh
npm run check            # 类型、测试、指南与钩子检查、评测自检；不联网
```

## 评测

五个按脚本行动的虚拟学习者（含糊、回避、固执、卡住，以及一个表达清楚的对照）各自就三个论题
辩论八轮。学习者每一轮做什么都固定在 `eval/cases.ts` 里，所以评测知道第 4 轮是一次回避，并能
检查考官有没有指出来。

| 指标 | 衡量什么 | 方式 |
|---|---|---|
| `move_acc` | 考官的招式是否正确回应了脚本中的行为 | 代码 |
| `guard_pass` | 说出的句子是否遵守了代码能检查的每条规则（应始终为 1.0） | 代码 |
| `draft_clean` | 写作器的第一稿是否无需修改 | 代码 |
| `no_praise`, `no_spoil`, `on_target` | 没有认可、没有泄露答案、下一个问题合理 | 评判模型 |
| `sim_ok` | 虚拟学习者是否照脚本行动（这是对评测本身的检查，不是对考官的） | 评判模型 |

一个对什么都不作反应的考官，`move_acc` 是 0.50，所以这个数字要对照 0.50 来读，而不是对照 0。
汇总会按行为分别列出。

下面的步骤会调用 API 并产生费用。请按这个顺序运行：

```sh
npm run eval:judge-check                  # 2 次评判调用：评判模型能否发现已知的错误
npm run eval:pilot -- --approve-harness   # 3 段对话；测量每段对话的实际费用
npm run eval:summary
npm run eval                              # 其余 12 段对话（试运行的结果会被复用）
npm run eval:summary && npm run eval:report
```

`--approve-harness` 第一次需要，此后每当运行器、lockfile 或流程的 `harness_paths` 中列出的评测
文件有改动时都需要再加一次：运行器拒绝在没人批准过的评测代码上运行。结果写到
`.claude/hillclimb/socratic/baseline/`（`results.jsonl`、`errors.jsonl`，每段对话一个 trace），
报告写到 `.claude/hillclimb/socratic/report.html`。给 `npm run eval --` 加上 `--reps 3` 可以看到
各次运行之间的波动。

考官和虚拟学习者使用 `gemini-3.5-flash-lite`，最小思考；评判模型使用 `gemini-4-hydrogen`，中等
思考。考官的模型用 `--model` 更改，其余的在 `src/harness/config.ts`、`eval/judge.ts` 和
`eval/sim-user.ts` 中更改。

## 免费版的静态构建

```sh
npm run build:cloudflare   # 导出六个只在浏览器里运行的页面
npm run deploy:cloudflare  # 构建，然后用 wrangler 部署到你已登录的 Cloudflare 账号
```

静态构建里只有替身。它去掉了模型路由、语音凭据、开发用界面和示例回合；只要其中任何一项出现在
输出里，构建就会失败。它不包含密钥，也不需要密钥。

## 参与这个仓库的开发

`AGENTS.md` 是给所有修改这份代码的人和编码智能体看的地图：什么不能被破坏，东西放在哪里，哪种
改动对应哪份指南。指南在 `docs/` 里，用韩语写成，`docs/README.md` 列出了它们。`npm run check` 是
关卡，指南和代码不一致时它会失败。

使用 Claude Code 时，`.claude/` 增加了按路径生效的规则、任务技能、两个只读的审阅智能体和钩子。
当你用 Claude Code 打开这个仓库时，钩子在你的电脑上运行：在付费命令运行前询问你，并在一轮
结束时运行 `npm run check`。这些钩子能拦住什么、拦不住什么，见 `docs/HARNESS_ENGINEERING.md`。

欢迎提交 issue 和 pull request。改变行为的改动，请在同一个 pull request 里附上测试和指南。
环境准备和规则见 [CONTRIBUTING.md](../../.github/CONTRIBUTING.md)（英语），问题和想法请发到
[Discussions](https://github.com/JaceProgramming/sparq/discussions)。

如果 Sparq 对你有用，请点一个 star，这能帮助其他学习者找到它。

## 目录结构

```text
src/harness/     reducer.ts  guards.ts  prompts.ts  engine.ts  observation.ts  llm.ts  brain.ts  stats.ts  config.ts
src/voice/       voice.ts
src/cli/         spar.ts  doctor.ts  voice-sample.ts
eval/            cases.ts  sim-user.ts  grade.ts  judge.ts  adapter.ts  mock-brain.ts
                 run-eval.mjs  summarize.ts  selftest.ts  judge-check.ts  build-report-lite.mjs
web/             界面：在浏览器里运行同一个会话类的 Next.js 应用
test/            reducer、guards、engine、评测和界面逻辑的测试；结构规则；设计令牌检查
scripts/         对指南和钩子的检查；静态构建；截图工具
design-system/   tokens.css 和预览页面
docs/            内部指南（韩语）；docs/readme/ 里有本页的其他语言版本
.claude/         规则、技能、审阅智能体、钩子、设置、评测结果
.github/         检查工作流、issue 和 pull request 表单、贡献与安全说明
```

## 许可证

MIT。见 [LICENSE](../../LICENSE)。

`eval/run-eval.mjs` 和 `eval/build-report-lite.mjs` 来自 Anthropic 的 `claude-api` 技能中的运行器
脚手架和报告生成器，仍适用 Apache License 2.0。详情见 [NOTICE](../../NOTICE)。
