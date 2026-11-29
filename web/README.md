# Wirepost web

Marketing site, docs, dashboard and hosted customer portal for Wirepost. Vite + React 19 + TypeScript + Tailwind CSS v4 + React Router 7 + TanStack Query 5.

The production build is written to `web/dist`, which the Go server embeds and serves.

## Commands

```sh
pnpm install
pnpm dev        # http://localhost:5173, proxies /v1, /healthz and /readyz to http://localhost:8080
pnpm build      # type-check and build into dist/
pnpm preview    # serve the built files
pnpm typecheck
pnpm lint
```

Point the dev proxy at another API with `WIREPOST_API=http://host:port pnpm dev`.

## Optional build settings (`web/.env`)

| Variable | Purpose |
| --- | --- |
| `VITE_CONTACT_EMAIL` | Enables the "Contact sales" button on the Enterprise plan |
| `VITE_REPO_URL` | Adds a source code link to the footer |
| `VITE_OPERATOR_NAME` | Legal entity named in the legal pages |
| `VITE_PUBLIC_API_URL` | API base URL shown in code samples |

Fonts are self-hosted from `public/fonts`; their licenses sit next to the files.
