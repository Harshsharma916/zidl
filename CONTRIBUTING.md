# Contributing

Bug reports and pull requests are welcome. For anything larger than a fix, please
open an issue first so we can agree on the approach.

## Set up

You need Node 22 or newer.

```sh
npm install
npm run dev        # the sandbox app with the panel, on http://localhost:4173
```

`npm run dev` builds the panel once. After changing it, run it again.

## Check your change

```sh
npm run typecheck
npm test
npm run build
npx playwright install chromium   # once
npm run test:e2e
```

Pull requests run the same four checks. No test needs a key, a server or the
network.

A bug fix should come with a test that fails without it.

## Where things are

| Folder | What it holds |
|---|---|
| `sdk/src/components/DevScribePanel` | The panel: tasks, comments, notes, chat, settings |
| `sdk/src/components/Excalidraw` | The drawing layer |
| `sdk/src/agent` | The model-key agent: providers, tools, file edits |
| `sdk/src/capture` | Screenshots |
| `sdk/src/utils` | Storage, configuration, server calls |
| `sdk/loader` | The small script served as `cdn.zidl.io/embed.js` |
| `common` | Types and board merging, shared with the hosted server |
| `bridge` | `zidl-bridge`, which connects the panel to Claude Code |
| `sandbox` | The page used by `npm run dev` and the browser tests |

The build makes four scripts. `embed.js` loads with the page. `excalidraw.js`,
`agent.js` and `capture.js` load when first needed. Only the drawing bundle may
import Excalidraw, which is 8 MB; the build fails if the panel does.

## Things to keep true

- The panel must never break the page it is on. Catch your errors.
- Styles live in a shadow root. Do not add styles to the host page.
- Local mode must work without a key or a server.
- The hosted server uses `common`, so changing a type there can affect saved
  boards. Add optional fields; do not rename or remove existing ones.

After changing dependencies, run `npm run notices` to update
`THIRD_PARTY_NOTICES.md`.

By contributing, you agree that your work is released under the
[MIT license](LICENSE).
