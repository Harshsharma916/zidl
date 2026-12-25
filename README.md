# Zidl

Point at what is broken in your running app, and fix it with AI.

Zidl is a panel you add to your web app with one script tag. Click an element to
pin a bug to it, draw on the page, record the steps that led there, then ask
Claude Code or your own model to fix it in your code.

![The Zidl panel beside a store page, with two bugs pinned to buttons](docs/screenshot.png)

## Add it to your app

```html
<script src="https://cdn.zidl.io/embed.js" data-env="development"></script>
```

Open your app and press the Zidl button. There is no account and no key: the
panel runs in **local mode** and saves everything in your browser.

| Attribute | What it does |
|---|---|
| `data-env` | The panel appears for `development` and `staging`, and stays hidden for anything else |
| `data-hosts` | Comma-separated hostnames to appear on, such as `localhost,*.staging.acme.com`. Replaces the `data-env` rule |
| `data-commit` | The commit your app was built from, saved with each pin |
| `data-zidl-key` | A key from zidl.io, to sync with a team |
| `data-demo-ping="off"` | Turns off the daily ping described below |
| `data-force` | Always show the panel |

The panel does not appear on phones.

## Fix things with AI

Open **AI chat** and choose **Connect a model**.

**Claude Code.** Run the bridge inside your app's git repo, then paste the token
it prints into the panel and press **Save**:

```sh
npx zidl-bridge
```

This needs [Claude Code](https://claude.com/claude-code) installed, and your app
open on `http://localhost`. The bridge lets Claude read and edit files in the repo
and search the web. It does not approve files elsewhere, fetching web pages, or
shell commands beyond the read-only ones Claude Code always allows. Claude Code
also follows your own settings, so anything you allow there stays allowed.

The panel keeps the bridge token in this browser's storage. While the bridge runs,
any script on the same page can read that token and use it to change your repo, so
run the bridge only beside pages whose scripts you trust.

**Your own key.** Paste a Claude, OpenAI or OpenRouter key and grant access to
your repo folder. Editing files needs Chrome or Edge. The key is kept in this
browser's storage and is sent only to that provider. Any script on the same page
can read it, so use a key with a spend limit.

## What is free, and what is hosted

Everything in this repo is free, and works for one person on one project.
[zidl.io](https://www.zidl.io) is the hosted service for sharing a board with
other people and working across several projects. Its server is not open source.
You can write your own: the panel's requests are described in
[docs/server-api.md](docs/server-api.md).

## Where your data goes

In local mode, tasks, notes, comments, drawings and chats stay in this browser
(IndexedDB and localStorage). Clearing site data deletes them. Signing up later
does not upload them.

Browser storage belongs to an address, not to an app. **Two apps you run on the
same port, such as `localhost:3000`, share one board and one chat history.** The
panel asks once per browser session whether the remembered repo folder belongs to
the app you have open. If you then switch apps on that port in the same tab, it
does not ask again, so check the folder name before asking for an edit.

These are the requests the panel makes on its own account:

- **The model you connect** receives your chat, the code it reads, the page address,
  and the task or comment you are working on: its text, steps, replies, and the
  pinned element's HTML. Screenshots, console errors and recorded network calls go
  too when you add them. Secret-looking URL parameters are removed from network
  calls, but **request and response bodies are not cleaned**, so check them first.
  Claude Code handles all this through your own installation.
- **esm.sh** serves Excalidraw's handwriting fonts when you draw text.
- **The daily ping.** The copy on `cdn.zidl.io`, used without a key, sends at most
  one request a day per browser to `be.zidl.io` with three fields: `id` (random,
  made by your browser), `host` (the page's hostname and port) and `version` (the
  panel's version). Add `data-demo-ping="off"` to stop it. A copy you build
  yourself has no server address, so it never sends it.
- **zidl.io**, only when you add a key.

## Run it from source

You need Node 22 or newer.

```sh
git clone https://github.com/Harshsharma916/zidl.git
cd zidl
npm install
npm run dev
```

Open http://localhost:4173. The sandbox page is red on yellow on purpose: its
styles try to break the panel, so a style leak is easy to see.

`npm run build` writes the panel to `sdk/dist`. Host that folder anywhere, keep
its files together, and point your script tag at `embed.js`.

To use your own server, set its address while building:

```sh
VITE_ZIDL_API_BASE=https://api.example.com npm run build
```

[CONTRIBUTING.md](CONTRIBUTING.md) covers the tests and the code layout.

## License

The code is [MIT](LICENSE). The Zidl name and logo are not covered by that
license: please give a fork its own name and logo. The built panel includes other
people's work, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
