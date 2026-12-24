# ぴぴのーと

A private, phone-first notebook. The screen is in casual Japanese. Drinks, karaoke, events, and anything else live in one place. Records stay on the phone unless you turn on optional couple sync.

The bottom of the screen has two tabs: **記す** (add a record) and **見る** (look one up). Settings is the gear at the top right.

The official build is at <https://joze003.github.io/kiroku-app/>. Records still never leave the phone; GitHub only hosts the app code. After you open that page once, you can add it to the home screen and use it offline.

Local `npm run dev` and `npm run preview` also serve the app under `/kiroku-app/`, the same path GitHub Pages uses.


## Privacy

- Everything is stored in IndexedDB on the device.
- The app does not ask for a PIN. The phone's own lock is the gate. If this phone already has records sealed with an old PIN, the app asks for that PIN once, then keeps the notebook open. Forgetting the PIN offers a reset that wipes this phone and starts fresh.
- Categories marked シークレット stay out of the timeline, calendar, and stats until you choose シークレットを表示. Their stored fields, and the account vault, are encrypted on the device with a key the app keeps locally.
- Backup files are a single JSON blob encrypted with a passphrase. The app does not remember that passphrase. Restoring one does not ask you to choose a PIN.
- The app does not send logs or analytics.
- Optional couple sync uploads every category unless you check 自分だけ. Those rows are encrypted in the browser with a passphrase the server never sees. A category checked as 自分だけ never leaves the device. Sync stays off until you turn it on under 右上の歯車 → ふたりで共有.

The home-screen name is **ぴぴのーと** and the icon is a notebook, so it does not advertise what is inside.

## Scripts

```bash
npm install
npm run dev      # http://127.0.0.1:5173/kiroku-app/
npm run test     # unit tests, couple sync, and storage, encryption, and PIN laws
npm run test:oracles
npm run build
npm run preview  # http://127.0.0.1:4173/kiroku-app/
npm run e2e      # build plus browser checks, including offline
```

## Add to the home screen

Open the installed page once while online so the app can cache itself. After that it opens with no network.

iPhone, Safari:

1. Open this page in Safari.
2. Tap the share button (square with an arrow).
3. Tap ホーム画面に追加.
4. Leave the name as ぴぴのーと and tap 追加.

Android, Chrome:

1. Open this page in Chrome.
2. Open the menu (three dots).
3. Tap アプリをインストール or ホーム画面に追加.
4. Tap インストール.

## Backup

右上の歯車 → バックアップ. Choose a passphrase of at least 8 characters. Keep the file. On a new phone, open ぴぴのーと and use 歯車 → バックアップ. The passphrase unlocks the file. You do not choose a PIN.

## ふたりで同期する（Supabase）

同期は任意です。オフのままなら、これまで通りこの端末だけに残ります。オンにすると、自分だけにしていないカテゴリが相手のスマホへ届きます。中身は合言葉から作った鍵で暗号化してから送ります。Supabase に残るのは暗号文と、ID・更新時刻・書いた人の ID です。表示名（たろう、など）だけはメンバー一覧用に平文です。

用意するもの: Supabase の無料プロジェクトが1つ、ふたりぶんのメールアドレス、口頭で伝える合言葉。`service_role` の鍵はアプリにも GitHub にも入れないでください。anon key は公開前提で、中身は RLS と暗号で守ります。

1. [Supabase](https://supabase.com/) でプロジェクトを作る。
2. SQL Editor を開き、`supabase/migrations/001_household.sql` の中身を貼って実行する。家は2人まで。招待コードがないと入れません。
3. Authentication → Providers → Email をオンにする。ふたりだけの利用なら Confirm email はオフにすると、招待のあとすぐ参加できます。オンのままなら、届いたメールを開いてからログインします。
4. Project Settings → API の **Project URL** と **anon public** key を控える。
5. このリポジトリの Settings → Secrets and variables → Actions → **Variables** に、次の2つを追加する。
   - `VITE_SUPABASE_URL` … `https://xxxx.supabase.co`
   - `VITE_SUPABASE_ANON_KEY` … anon public key
6. `main` へ push すると GitHub Actions がビルドし、Pages（`/kiroku-app/`）へ載る。URL をビルドに入れない場合は、各端末の 歯車 → ふたりで共有 に同じ URL と anon key を貼っても動きます。
7. 片方のスマホでアプリを開き、ふたりで共有 からアカウントを作り、「あたらしい家をつくる」。合言葉は8文字以上。画面に出た招待コード（またはコピーしたリンク `#/join/コード`）を相手に渡す。合言葉は別途、直接伝える。
8. 相手はリンクを開くか、招待コードを入力し、自分のメールでアカウントを作って合言葉を入れる。
9. カテゴリは最初から共有。家に入ると、既存の記録も届きます。名前がまだ無い記録には、共有した人の名前が付きます。自分だけにしたいカテゴリは、編集画面で「自分だけにする（ふたりで共有しない）」にチェックを入れる。この端末には残り、相手の画面からはそのカテゴリが消えます。
10. オフラインのあいだの変更は端末に溜まり、つながったときに送ります。同じ記録を両方で直したときは、あとから更新したほうが残ります。消した記録は、消した時刻が新しければ相手からも消えます。

無料枠のプロジェクトは、しばらく誰も使わないと休止します。`.github/workflows/supabase-keepalive.yml` が3日ごと（毎月1日、4日、7日…の 00:15 UTC）に、`households` を anon key で1回だけ読みます。書き込みはしません。anon には行が見えないので、空の結果か権限の応答で足ります。上の2つの Variables が入るまでは、何もせず成功して終わります。Actions タブから同じワークフローを手動で走らせることもできます。GitHub は、リポジトリに60日動きがないと、予定したワークフローを止めます。止まったら Actions タブで Supabase keep-alive を再度有効にしてください。

別の端末や、記録を消したあとの端末では、同じメールでログインすると、サーバーに残っている家をさがす。見つかったら家のIDを見せて、合言葉でひらく。「家をつくる」には進まない。合言葉をわすれたときは、その家から出て、あたらしい家をつくれる。

合言葉をわすれると、サーバー上の共有記録は復号できません。バックアップのあいことばは、合言葉とは別です。シークレットのカテゴリも、自分だけにしていなければ共有に含まれる。共有しても、サーバーが見るのは暗号文だけです。

## 通知（1.5.0）

歯車 → 通知設定。ふたり同期がつながっているとき、この端末で Web Push を受け取れる。カテゴリを直す画面で、期限リマインド・毎日リマインド・相手の更新通知をカテゴリごとに決める。シークレットは常にオフ。

暗号化同期の `sync_records` はそのまま。通知に出すカテゴリ名と題名だけ、通知オンのカテゴリに限って `notification_categories` と `reminder_items` に置く。

このリポジトリは関数もマイグレーションも自動では載せない。動かすときは次を一度行う。

1. SQL Editor で `supabase/migrations/004_notifications.sql` を実行する。
2. Vault に `VAPID_PUBLIC_KEY`、`VAPID_PRIVATE_KEY`、`VAPID_SUBJECT`、`PUSH_CRON_SECRET` を入れる。Edge Function の Secrets に同じ名前を入れてもよい。関数は環境変数を先に見る。
3. `supabase functions deploy push-notify --project-ref yqglinogmwqhuahfhcrj`。`verify_jwt` はオフ。
4. 15分ごとに `push-notify` の `{ "action": "cron" }` を、`x-cron-secret` 付きで呼ぶ。

## 米城さんの空き

歯車 → 髪　米城さんの空き。ブラウザからホットペッパーは直接読めない（`Access-Control-Allow-Origin` がない）ので、Supabase Edge Function が中継する。関数のソースは `supabase/functions/salon-availability/`。このリポジトリにはデプロイしない。

アプリは、すでに入っている Supabase の URL と anon key を使う。別の環境変数は足さない。ビルド時の `VITE_SUPABASE_URL` があるときはそれを使い、無いときは 歯車 → ふたりで共有 に保存した URL を使う。呼び出し先は次のとおり。

```text
POST {VITE_SUPABASE_URL}/functions/v1/salon-availability
apikey: {VITE_SUPABASE_ANON_KEY}
Authorization: Bearer {VITE_SUPABASE_ANON_KEY}
Content-Type: application/json
```

`supabase/config.toml` は `verify_jwt = false`。この画面はログインなしで開く。関数自身が、知っている3店舗以外と、`https://joze003.github.io` 以外の Origin を拒む。Origin の無いリクエスト（手元の curl など）は通す。ダッシュボードから載せるときは、この関数の JWT 検証をオフにする。

```bash
supabase functions deploy salon-availability --project-ref yqglinogmwqhuahfhcrj
```

秘密は置かない。ホットペッパーへの問い合わせは、画面を開いたとき、調べる週を変えたとき、メンズカット／女性カットを切り替えたとき、更新を押したとき、クーポンを変えるを開いたときだけ。ポーリングはしない。端末は約4分、関数のメモリは約3分、選んだ週の結果を覚えておく。更新はその両方を飛ばす。週はカレンダーで選ぶ。`week` は 0 が今日から7日間、1 が次の7日間で、最大 8。

リクエストと応答:

```json
{ "action": "availability", "salon": "annan", "couponId": "CP00000006381472", "couponName": "", "refresh": false, "week": 0 }
```

`salon` は `annan` / `toap` / `ruset`。`storeId` と `stylistId` を足すときは、その店舗の組と一致している必要がある。

```json
{
  "salon": "annan",
  "storeId": "H000397208",
  "stylistId": "T000452019",
  "couponId": "CP00000006381472",
  "couponName": "★男性予約用★メンズカット ￥4000",
  "missing": false,
  "fetchedAt": "2026-12-16T15:10:00.000Z",
  "week": 0,
  "days": [{ "label": "12/19(土)", "times": ["9:00", "21:00"] }]
}
```

`missing` が true のときは、選んだクーポンがページ上のクーポンと違うか、エラーページだった。`days` は空。

```json
{ "action": "coupons", "salon": "toap" }
```

```json
{
  "salon": "toap",
  "storeId": "H000594252",
  "stylistId": "T000785325",
  "fetchedAt": "2026-12-16T15:10:00.000Z",
  "coupons": [{ "couponId": "CP00000008554378", "name": "女性予約専用♪似合わせカット" }]
}
```

知らない店舗やクーポン ID は 400。ホットペッパーが応答しないときは 502 `{ "error": "upstream" }`。選んだクーポンは端末の localStorage（`hibi-salon-coupons`）に残る。
