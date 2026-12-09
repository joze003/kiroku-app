# ひびノート

A private, phone-first notebook for one person. The screen is in casual Japanese. Drinks, karaoke, events, and anything else live in one place. There is no account and no server.

The official build is at <https://joze003.github.io/kiroku-app/>. Records still never leave the phone; GitHub only hosts the app code. After you open that page once, you can add it to the home screen and use it offline.

Local `npm run dev` and `npm run preview` also serve the app under `/kiroku-app/`, the same path GitHub Pages uses.


## Privacy

- Everything is stored in IndexedDB on the device.
- Opening the app asks for a PIN. It locks again when the app is backgrounded, and after it sits idle.
- Categories marked シークレット are encrypted with AES-GCM. The key comes from the PIN through PBKDF2-SHA-256 (210,000 iterations). Until you choose シークレットを表示, those records stay out of the timeline, calendar, and stats.
- Backup files are a single JSON blob encrypted with a separate passphrase. The app does not remember that passphrase.
- The app does not send logs, analytics, or record data anywhere.

The home-screen name is **ひび** and the icon is a notebook, so it does not advertise what is inside.

## Scripts

```bash
npm install
npm run dev      # http://127.0.0.1:5173/kiroku-app/
npm run test     # unit tests plus storage, encryption, and PIN laws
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
4. Leave the name as ひび and tap 追加.

Android, Chrome:

1. Open this page in Chrome.
2. Open the menu (three dots).
3. Tap アプリをインストール or ホーム画面に追加.
4. Tap インストール.

The same steps are inside the app under メニュー → ホーム画面に追加.

## Backup

メニュー → バックアップ. Choose a passphrase of at least 8 characters, separate from the PIN. Keep the file. On a new phone, open ひびノート and tap バックアップからもどす on the PIN screen. The passphrase unlocks the file; you then choose a new PIN. Secret records are encrypted again with that new PIN.
