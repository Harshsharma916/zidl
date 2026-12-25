# zidl-bridge

Lets the [Zidl](https://github.com/Harshsharma916/zidl) panel in your web app use
the Claude Code installed on your computer.

Run it inside your app's git repo:

```sh
npx zidl-bridge
```

It prints a token. In the panel, open **AI chat**, choose **Connect a model**, paste
the token and press **Save**.

You need Node 18 or newer, [Claude Code](https://claude.com/claude-code), and your
app open on `http://localhost`. The bridge uses port 4319.

## What it allows

- It listens on `127.0.0.1` only, and refuses pages that are not on localhost.
- Every request needs the token, which changes each time the bridge starts.
- Claude can read and edit files in the repo and search the web. The bridge does not
  approve files elsewhere, fetching web pages, or shell commands beyond the read-only
  ones Claude Code always allows. Your own Claude Code settings still apply.
- The panel keeps the token in the browser's storage, where any script on the same
  page can read it. Run the bridge only beside pages whose scripts you trust.

MIT license.
