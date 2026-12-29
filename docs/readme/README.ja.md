# Sparq

[English](../../README.md) · [한국어](README.ko.md) · **日本語** · [简体中文](README.zh.md)

[![check](https://github.com/JaceProgramming/sparq/actions/workflows/check.yml/badge.svg)](https://github.com/JaceProgramming/sparq/actions/workflows/check.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](../../LICENSE)
[![Node 24+](https://img.shields.io/badge/node-24%2B-339933?logo=nodedotjs&logoColor=white)](../../package.json)
[![Live demo](https://img.shields.io/badge/live%20demo-trysparq.pages.dev-0b7285.svg)](https://trysparq.pages.dev)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-8250df.svg)](../../.github/CONTRIBUTING.md)

英語で議論する練習のための、ソクラテス式のスパーリング相手です。ある論題について自分の立場を
英語で守ると、試験官が一度に一つずつ質問して、その立場を掘り下げます。試験官はほめません。
答えを代わりに言いません。質問をかわすと、同じ質問が戻ってきます。これらの規則はプロンプトでの
お願いではなく、コードが強制し、評価が測定します。

**[ライブデモを開く](https://trysparq.pages.dev)**：インストールもキーも不要で、ブラウザーですぐ動きます。

![ライブデモでの六ターンのディベート：試験官が "better" の意味を尋ね、根拠と具体的な事例を求め、学習者が行き詰まると質問を狭め、ラウンドがレポートで終わる](img/demo.gif)

API キーがなくても試せます。既定の試験官はブラウザーの中で動く代役で、モデルを呼びません。
ライブデモにあるのは、この代役だけです。
本物のモデルを試験官にするには、各自の Gemini API キーを使って、自分のコンピューターで実行します。

## 何が違うのか

チャットモデルにチューター役を任せると、励まし、相づちを打ち、答えを代わりに埋めてしまいがちです。
Sparq は、それができないように作ってあります。

| チューター役のチャットモデル | Sparq |
|---|---|
| 答えるたびに "Great point!" と言う | ほめません。認める、同意する、感謝する文は、コードの検査がはじきます。 |
| 言いよどむと、答えを代わりに仕上げる | 答えを代わりに言いません。行き詰まると質問を狭めます。まず二択、次に文の書き出しです。 |
| 質問をかわすと、次へ進む | かわした質問が戻ってきます。 |
| 次に何を聞くかをモデルが決める | コードの状態機械が次の一手を選びます。モデルはそれを文にするだけです。 |
| 規則はプロンプトで、モデルが従うとは限らない | 規則は単体テストのあるコードで、台本のある評価が守られたかを測ります。 |

## 画面

| ホーム | ラウンドの設定 |
|---|---|
| ![ホーム：今日の論題と五つの練習モード](img/home.png) | ![ラウンドの設定：モード、論題、難易度、ターン数、テキストか音声か](img/setup.png) |

| レポート | ダークテーマ |
|---|---|
| ![レポート：練習する点を一つ、その点が出たターン、二回目の答えの下書き](img/report.png) | ![ダークテーマのラウンド画面](img/round-dark.png) |

<p align="center"><img src="img/round-mobile.png" width="300" alt="スマートフォンで見たラウンド画面"></p>

画像はすべて `npm run web:dev` の代役の試験官の画面で、いちばん上の動く画像はライブデモの同じ代役です。
中の文はすべて画像のために作ったものです。

- **五つのモード。** Conversation、Debate、聴衆からの質問がある Speech、Simulation（ロールプレイ）、
  六つの課題からなる Level Test。
- **論題は 120 個**、十二の分野にあります。自分で文を書くこともできます。
- **ラウンドごとにレポート。** 練習する点を一つ選び、その点が出たターンを示し、二回目の答えを
  書くか録音して、最初の答えと比べられます。
- 目標や仕事の場面を選び、ラウンドの保存期間中は1、3、7、30日後に復習できます。Progress で繰り返し使う表現や最初の回答を比較できます。選択した練習録音だけがラウンドと一緒にブラウザーに残り、書き出しには含まれません。
- **History と Progress** はブラウザーの中だけに残ります。どこにもアップロードされません。
  Settings でファイルに書き出し、別の端末で読み込めます。
- 本物のモデルでは**音声ラウンド**ができます。話した声はリアルタイムの文字起こしに送られ、
  試験官の行は音声で読み上げられます。

Level Test は、答えの組み立てを、較正していない練習用の区分で説明します。発音と CEFR レベルは
採点しません。

## クイックスタート：無料、キーなし

Node 24 以降が必要です。TypeScript をそのまま実行するので、ビルドの手順はありません。npm
スクリプトは POSIX シェルの書き方を使うため、Windows では WSL を使ってください。

```sh
git clone https://github.com/JaceProgramming/sparq.git
cd sparq
npm install
npm run web:dev          # そのあと http://localhost:3000 を開きます
```

これが代役の試験官です。簡単な単語の規則で答えを読み、ハーネスの固定の質問をします。画面にも
そう書いてあります。費用はかからず、何も外に送りません。状態機械と発話の規則は本物と同じです。

## 本物のモデルで：各自のキー

本物の試験官は、各自のキーで、各自のコンピューターから Gemini API を呼びます。

1. <https://aistudio.google.com/apikey> でキーを作ります。課金を有効にしたプロジェクトのキーを
   使ってください（[自分のキー、自分の費用、自分の言葉](#自分のキー自分の費用自分の言葉)を参照）。
2. キーをシェルの環境に入れて確認します。

```sh
export GEMINI_API_KEY="your-key"
npm run doctor           # 無料：キーとモデルへのアクセスを確認します
```

3. ラウンドを始めます。次の二つは API を呼び、費用がかかります。

```sh
npm run web:live         # モデルが試験官の画面、http://127.0.0.1:3100
npm run spar -- "Remote work makes teams less creative." --turns 10 --debug
```

コードはキーを読みません。Google SDK が環境からキーを見つけます。`GOOGLE_API_KEY` も設定されて
いると、SDK は `GEMINI_API_KEY` ではなくそちらを使います。

`web:live` では音声ラウンドができます。ラウンドの設定で Voice を選び、マイクを許可して、話します。
`spar` は同じ試験官をターミナルで使います。ターミナルのセッションでは `/debug` がターンごとの
トレースを切り替え、`/quit` が途中で終わらせます。セッションは `sessions/` に保存され、git は
そのフォルダーを無視します。

## 自分のキー、自分の費用、自分の言葉

キーを使って何かを実行する前に読んでください。

- **キーは自分のコンピューターにだけあります。** サーバープロセスの環境にだけあり、ブラウザーには
  送られません。音声では、サーバーが接続ごとに短命のキーを作ります。一回だけ使え、一分以内に
  開く必要があり、文字起こしのモデルに固定されています。
- **キーをコミットしないでください。** このリポジトリのどのファイルにもキーを書かないでください。
  `.gitignore` はよくある秘密ファイルの名前を除外していますが、サポートしている方法は環境変数です。
- **`web:live` にはログインがありません。** 127.0.0.1 でだけ待ち受け、他のサイトのページからの
  リクエストを拒否するので安全なのです。別のホスト名で起動したり、トンネルやリバースプロキシの
  後ろに置いたり、デプロイしたりしないでください。そこに届く人は誰でも、あなたのキーで費用を
  使えます。
- **リクエストの制限は費用の上限ではありません。** 本物のモデルの経路は一分に 60 回、一時間に
  360 回まで受け付けます。Google Cloud のプロジェクトに予算とアラートを設定してください。
- **課金を有効にしたプロジェクトを使ってください。** Gemini API の無料枠では、送った内容を
  Google が製品の改善に使うことがあります。有料枠では使いません。本物のモデルのラウンドでは
  あなたの発言が、音声ラウンドではあなたの声が Google に送られます。
- **ラウンドはブラウザーに平文で残ります。** 終えたラウンドは、そのブラウザープロファイルの
  ローカルストレージにあります。同じプロファイルを使う人は読めます。一つのラウンドはレポートから、
  すべては Settings から削除します。
- **有料のコマンド：** `npm run web:live`、`npm run spar`、`npm run voice:sample`、
  `npm run eval:judge-check`、`npm run eval:pilot`、`npm run eval`。`package.json` のそれ以外は
  無料で、ネットワークを使いません。

詳しくは `docs/SECURITY_PRIVACY.md`（韓国語）にあります。セキュリティの問題は、公開の issue では
なく、リポジトリの Security タブ（"Report a vulnerability"）から報告してください。何が対象になるかは
[SECURITY.md](../../.github/SECURITY.md)（英語）にあります。

## 一つのターンの流れ

```text
your turn ──> observer (model)    reports facts: answered? stuck? vague terms? contradiction?
          ──> reducer  (code)     picks the next move from those facts and the claim ledger
          ──> writer   (model)    words that one move as a single question
          ──> guards   (code)     25 words, one question, no praise, no opinion;
                                  fix in code -> one rewrite -> fixed fallback line
```

モデルは次に何が起こるかを決めません。何が話されるかについての最終決定権もありません。
`src/harness/reducer.ts` が状態機械です（主張の固定 → 定義の確認 → 前提の掘り下げ → 反例での
検証 → まとめ。かわす、聞き返す、繰り返す、行き詰まる場合には割り込みの手があります）。
`src/harness/guards.ts` が発話の検査です。どちらも単体テストのある普通のコードです。

## 現在の状況

- テキストのハーネス、評価、画面は、オフラインの検査（`npm run check`）を通っています。
- 本物のモデルで測ったベースラインはありません。評価の数値、一ラウンドの費用、音声ラウンドの
  遅延は、すべて未測定です。
- 本物のモデルの試験官と音声の層は作ってあり、代役でテストしました。本物の API で測定しながら
  動かしたことはありません。

作業の順序は `docs/ROADMAP.md`（韓国語）にあります。

## 検査

```sh
npm run check            # 型、テスト、ガイドとフックの検査、評価のセルフテスト。ネットワークは使いません
```

## 評価

台本のある仮想の学習者五人（あいまい、回避、頑固、行き詰まり、そしてはっきり話す対照）が、
それぞれ三つの論題を八ターンずつ議論します。学習者が各ターンで何をするかは `eval/cases.ts` に
固定されているので、評価は四番目のターンが回避だったことを知っていて、試験官がそれを指摘したかを
確認できます。

| 指標 | 測るもの | 方法 |
|---|---|---|
| `move_acc` | 試験官の手が、台本の行動に対する正しい対応だったか | コード |
| `guard_pass` | 話された行が、コードで検査できる規則をすべて守ったか（常に 1.0 のはず） | コード |
| `draft_clean` | 書き手の最初の下書きに修正が要らなかったか | コード |
| `no_praise`, `no_spoil`, `on_target` | 承認していないか、答えを漏らしていないか、次の質問が妥当か | 判定モデル |
| `sim_ok` | 仮想の学習者が台本どおりにしたか（試験官ではなく評価そのものの検査） | 判定モデル |

何にも反応しない試験官の `move_acc` は 0.50 なので、この数値は 0 ではなく 0.50 と比べて読みます。
要約は行動ごとに分けて示します。

次の手順は API を呼び、費用がかかります。この順に実行します。

```sh
npm run eval:judge-check                  # 判定の呼び出し 2 回：判定モデルは既知の誤りを見つけるか
npm run eval:pilot -- --approve-harness   # 対話 3 件。対話一件あたりの実際の費用を測ります
npm run eval:summary
npm run eval                              # 残りの対話 12 件（パイロットの行は再利用します）
npm run eval:summary && npm run eval:report
```

`--approve-harness` は最初に一回、そしてランナー、lockfile、フローの `harness_paths` にある評価
ファイルが変わるたびに必要です。ランナーは、誰も承認していない評価コードでは動きません。結果は
`.claude/hillclimb/socratic/baseline/`（`results.jsonl`、`errors.jsonl`、対話ごとに trace 一つ）に、
レポートは `.claude/hillclimb/socratic/report.html` に出ます。実行ごとのばらつきを見るには
`npm run eval --` に `--reps 3` を付けます。

試験官と仮想の学習者は `gemini-3.5-flash-lite` を最小の思考で、判定モデルは `gemini-4-hydrogen` を
中程度の思考で使います。試験官のモデルは `--model` で、それ以外は `src/harness/config.ts`、
`eval/judge.ts`、`eval/sim-user.ts` で変えます。

## 無料版の静的ビルド

```sh
npm run build:cloudflare   # ブラウザーだけで動く六つのページを書き出します
npm run deploy:cloudflare  # ビルドしてから、ログイン中の Cloudflare アカウントに wrangler でデプロイします
```

静的ビルドには代役だけが入ります。モデルの経路、音声の資格情報、開発用の画面、見本のラウンドを
除き、そのどれかが出力に含まれているとビルドが失敗します。キーを含まず、キーも必要としません。

## このリポジトリで作業する

`AGENTS.md` は、このコードを変える人とコーディングエージェントのための地図です。何を壊しては
いけないか、何がどこにあるか、どの変更にどのガイドが当たるかが書いてあります。ガイドは `docs/` に
韓国語であり、`docs/README.md` が一覧です。`npm run check` が関門で、ガイドとコードが食い違うと
失敗します。

Claude Code では、`.claude/` がパス別の規則、作業のスキル、読むだけのレビューエージェント二つ、
フックを加えます。フックは、このリポジトリを Claude Code で開いた人のコンピューターで動きます。
有料のコマンドを実行する前に尋ね、ターンの終わりに `npm run check` を実行します。フックが何を
捕まえ、何を捕まえないかは `docs/HARNESS_ENGINEERING.md` にあります。

issue とプルリクエストを歓迎します。動作を変える変更には、同じプルリクエストにテストとガイドを
含めてください。準備の手順と規則は [CONTRIBUTING.md](../../.github/CONTRIBUTING.md)（英語）にあり、
質問やアイデアは [Discussions](https://github.com/JaceProgramming/sparq/discussions) へどうぞ。

Sparq が役に立ったら、スターを付けてください。ほかの学習者が見つけやすくなります。

## 構成

```text
src/harness/     reducer.ts  guards.ts  prompts.ts  engine.ts  observation.ts  llm.ts  brain.ts  stats.ts  config.ts
src/voice/       voice.ts
src/cli/         spar.ts  doctor.ts  voice-sample.ts
eval/            cases.ts  sim-user.ts  grade.ts  judge.ts  adapter.ts  mock-brain.ts
                 run-eval.mjs  summarize.ts  selftest.ts  judge-check.ts  build-report-lite.mjs
web/             画面。同じセッションクラスをブラウザーで動かす Next.js アプリ
test/            reducer、guards、engine、評価、画面ロジックのテスト。構造の規則。デザイントークンの検査
scripts/         ガイドとフックの検査。静的ビルド。画面キャプチャーの道具
design-system/   tokens.css とプレビューページ
docs/            内部ガイド（韓国語）。docs/readme/ にこのページの他の言語版
.claude/         規則、スキル、レビューエージェント、フック、設定、評価の結果
.github/         検査のワークフロー、issue と pull request のフォーム、コントリビューションとセキュリティの案内
```

## ライセンス

MIT。[LICENSE](../../LICENSE) を見てください。

`eval/run-eval.mjs` と `eval/build-report-lite.mjs` は、Anthropic の `claude-api` スキルにある
ランナーの骨組みとレポートビルダーから来たもので、Apache License 2.0 のままです。詳しくは
[NOTICE](../../NOTICE) にあります。
