# The server API

These are all the requests the panel makes to a Zidl server. A server that
answers them can replace the hosted one. Set its address when you build the panel:

```sh
VITE_ZIDL_API_BASE=https://api.example.com npm run build
```

The TypeScript types named here are in [`common/`](../common): `session.ts`
(`Session`, `Task`, `Note`, `Drawing`, `PinComment`), `board.ts` (`BoardPatch`),
`chat.ts` (`ChatMessage`, `ChatChange`, `ChatThreadSummary`) and `labels.ts`
(`Label`).

## Rules for every request

- **Key.** The page's `data-zidl-key` is sent in the `x-zidl-activation` header.
  It is visible in the page source, so treat it as a project address, not a
  password: never return anything you would not show to every visitor of that page.
- **CORS.** The panel runs on other people's origins and sends no cookies. Answer
  with `Access-Control-Allow-Origin: *`, and allow the headers `content-type` and
  `x-zidl-activation` and the methods GET, POST, PUT, PATCH and DELETE.
- **Bodies** are JSON. Errors are any non-2xx status; the panel reads only the
  status.
- **Status codes.** `403` for a bad key or a project the key cannot reach, `404`
  for something missing, `400` for a bad body, `413` for one that is too large.
  The hosted server accepts up to 2 MB per project request.

## Key check

### `GET /api/entitlements`

Called first. The panel waits for the answer before it uses the key.

```json
{ "plan": "builder", "features": ["annotate", "pin-bug", "share"] }
```

`plan` is any name. `features` switches parts of the panel on. A `401` or `403`
means the key is wrong: the panel says so and falls back to local mode. After any
other failure it keeps the key and switches every feature on.

## Projects

| Request | Body | Answer |
|---|---|---|
| `GET /api/projects?teamId=<id>` | | `{ "projects": Project[] }`. `teamId` is optional |
| `POST /api/projects` | `{ "name", "teamId"? }` | `Project` |
| `PATCH /api/projects/:id` | `{ "name" }` | `Project` |
| `DELETE /api/projects/:id` | | Any 2xx. Delete its board and chats too |

```ts
interface Project { id: string; name: string; writeKey: string; teamId: string | null }
```

The panel stores `writeKey` but does not send it, so it can be any string.

## Board

A project has one board, stored as a `Session`. Create an empty one the first time
it is read (`createSession` in `common/session.ts`).

| Request | Body | Answer |
|---|---|---|
| `GET /api/projects/:id/board` | | `{ "board": Session }` |
| `PUT /api/projects/:id/board` | `{ "patch": BoardPatch }` | `{ "board": Session }` |
| `POST /api/projects/:id/tasks` | `{ "task": Task }` | `{ "task": Task }` |
| `PATCH /api/projects/:id/tasks/:taskId` | `{ "task": Task }` | `{ "task": Task }` |
| `DELETE /api/projects/:id/tasks/:taskId` | | `{ "task": Task }` |
| `POST /api/projects/:id/notes` | `{ "note": Note }` | `{ "note": Note }` |
| `PATCH /api/projects/:id/notes/:noteId` | `{ "note": Note }` | `{ "note": Note }` |
| `DELETE /api/projects/:id/notes/:noteId` | | `{ "note": Note }` |
| `POST /api/projects/:id/pin-comments` | `{ "comment": PinComment }` | `{ "comment": PinComment }` |
| `PATCH /api/projects/:id/pin-comments/:commentId` | `{ "comment": PinComment }` | `{ "comment": PinComment }` |
| `DELETE /api/projects/:id/pin-comments/:commentId` | | `{ "comment": PinComment }` |
| `POST /api/projects/:id/drawings/batch` | `{ "drawings": Drawing[] }`, at most 10 | `{ "synced": string[] }` |

- **The panel makes the ids.** `POST` and `PATCH` both carry the whole item and
  behave the same: save it under its own id.
- **Merge with `applyToBoard`** from `common/board.ts`. The incoming item wins, and
  comments and replies are combined instead of replaced.
- **Deleting sets `deletedAt`** and keeps the row. Otherwise someone with an old
  copy would bring the item back.
- **Drawings are all or nothing.** The panel treats any 2xx as the whole batch
  saved and does not read `synced` (each drawing's `drawingKey`). If one drawing
  cannot be saved, answer with an error and the panel sends the batch again later.

## Teams

| Request | Body | Answer |
|---|---|---|
| `GET /api/sdk/teams` | | `{ "teams": Team[] }` |
| `POST /api/sdk/teams/:teamId/labels` | `{ "name", "color" }`, `color` as `#rrggbb` | `{ "label": Label }` |

```ts
interface Team {
  id: string
  name: string
  createdBy: string
  members: { id: string; name: string; role: string }[]
  labels: Label[]
}
```

For a server without teams, return `{ "teams": [] }`. Do not put email addresses in
`name`: every visitor of the page can read this answer.

## Chat

`:threadId` is a task's id, `_project`, or an id starting with `_chat_` for a chat
that belongs to no task. Do not require it to match a task on the board.

| Request | Body | Answer |
|---|---|---|
| `GET /api/projects/:id/tasks/:threadId/chat` | | `{ "messages": ChatMessage[], "changes": ChatChange[] }`, oldest first |
| `GET /api/projects/:id/chat/changes` | | `{ "changes": ChatChange[] }` for the whole project, oldest first |
| `GET /api/projects/:id/chat/threads` | | `{ "threads": ChatThreadSummary[] }`: only `_project` and `_chat_` threads, newest first, at most 30 |
| `PUT /api/projects/:id/tasks/:threadId/chat/messages/:messageId` | `{ "message": ChatMessage }` | Any 2xx |
| `PUT /api/projects/:id/tasks/:threadId/chat/changes/:changeId` | `{ "change": ChatChange }` | Any 2xx |
| `PUT /api/projects/:id/tasks/:threadId/chat/images/:imageId` | `{ "image": { "mediaType", "data" } }`, `data` in base64 | Any 2xx |
| `GET /api/projects/:id/tasks/:threadId/chat/images/:imageId` | | The image bytes, with `content-type` set to `image/png` or `image/jpeg` |

Every `PUT` creates or replaces. An image is sent before the message that uses it.
A thread's title is the start of its first user message.

## The daily ping

### `POST /api/demo/ping`

Sent without a key, at most once a day per browser, only by a panel that has a
server address but no `data-zidl-key`. Any answer is ignored, so a server can leave
this out.

```json
{ "id": "dmo_4f1c…", "host": "localhost:5173", "version": "1.0.31" }
```
