# 課題ダッシュボード（Windows / Mac アプリ）

課題ダッシュボードをパソコンのアプリとして使うためのものです。

- 画面はアプリの中で動きます。データは今までどおり Apps Script（PBL試作2）のサーバーとやりとりします
- 画面の中身は、起動のたびにサーバーから最新のものを取ってきて保存します。Apps Script にデプロイするだけで、アプリにも反映されます
- 前回の画面を覚えているので、すぐ開きます。ネットがなくても前回のデータは見られます
- タイトルバーの「マップ」または「表示」→「キャンパスマップ」から、近畿大学工業高等専門学校の3Dマップを別ウィンドウで開けます。地図はアプリに同梱されているので、初回からオフラインで使えます
- アプリ本体の更新は、この GitHub の Release から自動で取ってきます

## インストール

[Releases](https://github.com/kukkiiKUNN/kadai-dashboard/releases/latest) から、自分のパソコンに合うファイルをダウンロードします。
ファイル名にバージョンが入っていないので、`https://github.com/kukkiiKUNN/kadai-dashboard/releases/latest/download/ファイル名` でいつも最新版を直接ダウンロードできます。

| パソコン | ファイル |
| --- | --- |
| Mac（M1〜M5 などの Apple シリコン） | `KadaiDashboard-mac-arm64.dmg` |
| Mac（Intel） | `KadaiDashboard-mac-x64.dmg` |
| Windows | `KadaiDashboard-win-setup.exe` |

### Mac

1. DMG を開いて、「課題ダッシュボード」を「アプリケーション」フォルダにドラッグします
2. はじめて開くときは「開発元を確認できません」と出ます。「システム設定 → プライバシーとセキュリティ」の下のほうにある「このまま開く」を押します
3. アップデートを自動で入れるには、アプリが「アプリケーション」フォルダに入っている必要があります
4. 動かないときは `~/Library/Application Support/KadaiDashboard/startup.log` に起動の記録が残ります

### Windows

1. `win-setup.exe` を開くと、自動でインストールされます
2. 「Windows によって PC が保護されました」と出たら、「詳細情報」→「実行」を押します

## アップデート

- アプリは起動して少したってから、それと6時間ごとに、新しいバージョンがないか確かめます
- 新しいバージョンがあると、上のバーに「アップデート x.y.z」が出ます。押すとダウンロードして、アプリが一度閉じてから自動でもう一度開きます
- メニューの「アップデートを確認…」から、自分で確かめることもできます
- ダッシュボードの画面（Apps Script の本番）が新しくなった時は、アプリを使っていない間（ほかのアプリを見ている・最小化）に自動で新しい画面に入れかわります。使っている途中なら、上のバーに「画面を新しくする」が出ます。音楽を鳴らしている時や、文字を打ちかけの時は入れかえません

## 新しいバージョンを出すとき

次のどれかで、GitHub Actions が Mac 用と Windows 用を作って Release に置きます（10〜15分くらい）。

- `desktop/package.json` の `version` を上げて main に push する（その版の Release がまだないときだけ動きます）
- GitHub の「Actions」→「リリース」→「Run workflow」で、バージョン（例 `1.0.1`）を入れて実行する
- タグを送る：`git tag v1.0.1 && git push origin v1.0.1`

アプリに入るバージョン番号は、出す Release のバージョンに自動でそろいます。

## Spotify を鳴らすための準備（1回だけ）

アプリの中で Spotify を鳴らすには、保護された音楽を再生する仕組み（Widevine）が入った castLabs 版の Electron を使い、さらに castLabs の無料サービス EVS で署名（VMP 署名）します。

1. パソコンで `pip install castlabs-evs` を入れて、`python -m castlabs_evs.account signup` でアカウントを作ります（メールの確認があります）
2. GitHub のこのリポジトリの「Settings → Secrets and variables → Actions」に、次の2つを登録します
   - `EVS_ACCOUNT_NAME` … EVS のアカウント名
   - `EVS_PASSWD` … EVS のパスワード
3. 次のリリースから、自動で署名されます

Secrets がなくてもビルドはできますが、そのときは Spotify が鳴らないことがあります。

## サーバー側（PBL試作2）に必要なもの

`コード.gs` の次の2つが、アプリ用の受け口です。消さないでください。

- `doGet` の中の `if (e && e.parameter && e.parameter.app === "1") return appBoot_();`
- `appSend_` / `appToken_` / `appBoot_` / `doPost`

アプリは `?app=1` で画面（HTML）を受け取り、サーバーの関数は `doPost` で呼びます（`google.script.run` のかわり）。よその Web ページから勝手に呼ばれないように、アプリだけが知っている合言葉（`appToken`）を確かめています。

## ファイル

| ファイル | 役目 |
| --- | --- |
| `main.js` | ウィンドウ、上のバー、ログイン、リンクの開き方、ダウンロード、Dock の数字 |
| `campus.js` | 3Dマップ用の独立したウィンドウ。ビルド時に `../campus/` のファイルを同梱します。マップの更新をオフライン版に反映するにはアプリのリリースが必要です |
| `server.js` | Apps Script とのやりとり |
| `updater.js` | GitHub の Release からのアップデート |
| `shim.js` | `google.script.run` のかわり |
| `cli.js` | このパソコンの Claude Code / Codex を呼ぶ（作業フォルダの中だけ書ける） |
| `folder.js` | アプリ専用フォルダ（書類/課題ダッシュボード）。画面からはこの中だけ読み書きできる |
| `preload.js` | 画面とアプリ本体をつなぐ |
| `pages/` | 上のバー、ログイン案内、読みこみ中、オフラインの画面 |
| `build/` | アイコンと、ビルドのあとの署名 |
| `assets/` | Web 版のタブに出すアイコンなど |
