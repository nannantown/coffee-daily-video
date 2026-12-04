# コーヒー動画の声を morioki に統一

2026-12-04 オーナー指示「openground coffeeもお願い その他声を使っているのも全部」により、新しく生成するコーヒー動画のナレーションを morioki（AivisSpeech、ノーマル）にする。原稿・読み辞書・字幕の表記は変えない。YouTubeとInstagramは同じ音声を使う。

- AI Trend Dailyで確認済みの `aivis-engine.mjs` / `aivis-tts.mjs` を同じ内容で使用する。公式CPU画像は `cpu-1.3.0`、moriokiモデルは `baaae3c0-7b22-4605-8ba5-80c959b41a48` に固定。画像取得は最大3回、起動とmorioki初期化は合計5分まで。モデル・BERTはActionsのキャッシュに保存する。
- `generate-audio.mjs` はmoriokiを必須にする。別の声を指定した場合や、初期化・合成が失敗した場合は動画の描画・投稿の前に停止する。旧声への自動切り替えはしない。以前の音声長・字幕の成功ファイルも残さない。
- 48 kbps CBR MP3と字幕時刻を出力する。既存の話速指定 `+15%` / `+25%` / `+35%` は同じ声の `speedScale` 1.15 / 1.25 / 1.35へ変換する。パイプラインが行う速い話速・短いテンプレートでの再生成を含め、音声合成は合計4分以内、1区間最大2回まで。58秒の目標と59.5秒の上限は従来どおり。
- Engineはフォント・npmの準備と並行して起動する。初回の準備の余裕を確保するためジョブ上限を15分から20分にする。日付の予備起動判定・二重投稿の記録・IGの再試行は変更しない。IGの再試行は保存済みの同じ動画を使い、公開済み動画を置き換えない。

確認は `npm test` と `npm run typecheck`。生成コマンドの回帰試験では、morioki成功時の読み辞書と字幕、従来の話速指定、合成失敗時の停止、全再生成で同じ締切を使うことを確認する。

投稿しない試走（ブランチをpushした後に司令塔が実行）:

```sh
gh workflow run daily-video.yml --repo nannantown/coffee-daily-video --ref codex/morioki-rollout-20261204 -f dry_run=true -f sample=sample
```

`sample=sample` は見本原稿 `data/samples/brew-lesson.sample.json` を使用し、ブランチでは検証モードになり、統計取得・SNS投稿・履歴コミットを行わない。ログの `Voice: morioki`、試走動画の声と字幕、59.5秒以内を確認する。元に戻す場合はこの変更をrevertするPRを作る。リポジトリ変数やCLIで旧声へ切り替える経路は残さない。

一次資料: [AivisSpeech Engine公式README](https://github.com/Aivis-Project/AivisSpeech-Engine)、[Docker image pull](https://docs.docker.com/reference/cli/docker/image/pull/)（AI Trend Daily導入時に2026-12-03確認）。
