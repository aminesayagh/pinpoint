# Pinpoint

A Chrome extension for visual QA. Browse a website normally, select elements, leave comments,
then send the reviewed feedback to Linear as one issue per comment.

## Develop

```sh
pnpm install
pnpm dev        # opens Chrome with the extension loaded and hot reload
```

Load a build in your own Chrome: `pnpm build`, open `chrome://extensions`, enable
Developer mode, click **Load unpacked** and choose `.output/chrome-mv3`.

## Commands

| Command                                        | What it does                               |
| ---------------------------------------------- | ------------------------------------------ |
| `pnpm dev`                                     | Development build with hot reload          |
| `pnpm build`                                   | Production build in `.output/chrome-mv3`   |
| `pnpm zip`                                     | Production build packed as a zip           |
| `pnpm typecheck` / `pnpm lint` / `pnpm format` | TypeScript, ESLint, Prettier               |
| `pnpm check`                                   | Type check, lint, tests and build together |

## Performance

- **React Scan** runs in `pnpm dev` only: each React component is outlined as it renders, in the
  side panel, the comment box and the comment card. Gray outlines are renders that changed
  nothing. Its toolbar shows why a component rendered. The built extension doesn't include it.
- **React DevTools Profiler** (the React Developer Tools Chrome extension) records how long each
  render takes. Open DevTools on the side panel (right-click › Inspect), or on a card or comment
  box frame, then the Profiler tab.
- **Chrome's Performance tab** on the reviewed page shows the cost of Pinpoint's pins and comment
  box there, which aren't React.

## Stack

pnpm, TypeScript, [WXT](https://wxt.dev) (Manifest V3), React, React Aria Components (Pinpoint's own UI components in src/components/ui), Tailwind CSS v4.

## Connecting Linear

Open the side panel and press **Connect Linear**. Linear asks you to sign in and approve
Pinpoint; the issues are then created under your name. There is no key to copy.

Pinpoint uses Linear OAuth with PKCE, so the extension holds no client secret. The access token
(24 hours) and its refresh token are kept in `chrome.storage.local`, and refreshed on use.
**Disconnect** revokes them in Linear.

### Setting up the OAuth application (once)

1. In Linear, create an OAuth application: <https://linear.app/settings/api/applications/new>.
2. Callback URL: `https://feekbabdgfcjkmpcknlnfdhgncefojdh.chromiumapp.org/`.
3. Put its client ID in `LINEAR_CLIENT_ID` (`src/features/linear/oauth.ts`). It is not a secret.

The callback URL works because the extension id is fixed by the `key` in `wxt.config.ts`. The
matching private key is kept outside the repository; without it the id stays the same for
unpacked builds, but packing a `.crx` needs it.

## Permissions

| Permission                                 | Why                                                                                                                                                                                                    |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `sidePanel`, `storage`, `unlimitedStorage` | The panel UI, settings, and drafts with screenshots                                                                                                                                                    |
| `tabs`, `scripting`                        | Know which site the current tab shows; load the selection script there                                                                                                                                 |
| `api.linear.app`, `storage.googleapis.com` | Linear's API, and the host Linear signs screenshot uploads for                                                                                                                                         |
| All websites (optional)                    | Asked once, on the first **Allow** in the panel: Chrome only allows screenshots with it. Pinpoint keeps its own list of allowed sites and only runs there; **Remove access** takes a site off the list |
| `Alt+Shift+S`                              | Opens the panel and starts a comment: drag over what needs a change                                                                                                                                    |

## Demo page

`demo/index.html` is a small fake shop with deliberate flaws (a typo, a badly wrapping name, a
modal popup) to try Pinpoint on: `python3 -m http.server 8123 -d demo`, then open
http://localhost:8123.

## Sending to Linear

- **Send**, in the footer of the session, opens a preview: the destination, the issue titles in reading order, the priority and the labels. **Create N issues** creates one issue per checked comment, with its screenshot and a folded technical section.
- Each comment's id is used as its issue's id, so Linear refuses a duplicate.
- If a send is cut short or gets no answer, the comment shows **Not confirmed**. **Check in Linear** looks the issue up: if it is found, its link is kept; if not, the comment can be sent again. Failed comments are included in the next send.
