# Talkmate

[英会話を開く](https://unconditioallove.github.io/test/) · [デザイン流用元](https://github.com/unconditioalLOVE/LIKE-LINE)

## 初回設定

1. Cloudflare Workers Free のアカウントと Node.js 22 以降を用意します。リポジトリを取得し、次を実行します。

```sh
cd worker
npx wrangler@4 login
npx wrangler@4 deploy
npx wrangler@4 secret put APP_SECRET
```

2. APP_SECRET にはパスワード管理アプリ等で生成した十分長いランダムな英数字を入力し、自分だけで保管します。未登録の間は API 呼び出しが拒否されます。次のうち利用するサービスだけ、各コマンドのプロンプトで値を入力します。

- [Cloudflare](https://dash.cloudflare.com/) の対象アカウント概要の ID を `npx wrangler@4 secret put ACCOUNT_ID` で登録します。マイプロフィール → API トークン → カスタムトークンで対象アカウントの Workers AI 読み取り・編集を許可し、`npx wrangler@4 secret put CF_TOKEN` で登録します。
- [Groq](https://console.groq.com/keys) でキーを作成し `npx wrangler@4 secret put GROQ_KEY` で登録します。
- [Gemini](https://aistudio.google.com/apikey) でキーを作成し `npx wrangler@4 secret put GEMINI_KEY` で登録します。

3. Pages の検索欄右側のAIアイコン、またはトーク右上のメニューで deploy 時の自分の https://…workers.dev と APP_SECRET を入力して接続します。API キーを画面に入力しないでください。合言葉はページを再読み込みするたびに必要です。各社への送信を許可し、会話と添削それぞれでモデルを指定して接続テストを実行します。テストも利用枠を消費します。
4. ＋ で友達を作成します。日本語は英訳してから送信します。英文をタップすると解説や失敗時の再試行ができます。節約モードでは会話用モデルが添削も行います。

## 利用制限と保存

Worker は指定 Origin、合言葉、IP ごとに毎分30回の制限を使用します。制限は Cloudflare の拠点単位で、課金の上限保証はありません。各社の無料枠やデータ利用条件を確認し、課金を有効にしている場合は特に注意してください。

[Cloudflare 20B](https://developers.cloudflare.com/workers-ai/models/gpt-oss-20b/) · [120B](https://developers.cloudflare.com/workers-ai/models/gpt-oss-120b/) · [Groq](https://console.groq.com/docs/models) · [Gemini](https://ai.google.dev/gemini-api/docs/pricing)

履歴や設定は端末の IndexedDB に保存され、サイトデータ削除で失われます。同じ GitHub Pages オリジンの他のページとストレージを共有します。複数タブでの同時編集は避けてください。利用回数は端末からの試行数です。残り回数は各社の応答ヘッダーがある場合のみ表示し、日次残量とは限りません。
