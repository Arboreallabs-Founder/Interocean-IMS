# Coal IMS

Inventory and approvals for a coal distributor, on WhatsApp and the web.

- [Product requirements](docs/PRD.md)
- [Open questions](docs/questions.md)

## Status

Phase 1 (users, permissions and settings) is built. Stock, orders, AI reading and WhatsApp logging come in later phases; see the build plan in the PRD.

## Run it locally

You need Node 22.12 or newer and a [Supabase](https://supabase.com) project.

1. Run `npm ci`.
2. Copy `.env.example` to `.env.local` and fill in the Supabase values.
3. Apply every file in `supabase/migrations` to the Supabase project, in filename order.
4. Run `npm run dev` and open http://localhost:3000.
5. Sign up straight away. **The first account created becomes the owner**, and public sign-up then closes. Everyone else joins by invitation.

## Checks

| Command | What it does |
|---|---|
| `npm run typecheck` | Checks types |
| `npm run lint` | Checks code style |
| `npm test` | Runs the tests |
| `npm run build` | Builds for production |

## More

- [Sign-up and password emails](docs/auth-emails.md)
- [Docker](docs/docker.md)
- [Fixing WhatsApp connection problems](docs/whatsapp-connection-troubleshooting.md)
- [Changing the encryption key](docs/encryption-key-rotation.md)
- [Public API](docs/public-api.md)

## Licence

MIT. Built on [wacrm](https://github.com/ArnasDon/wacrm) by Arnas Donauskas; keep the notice in [LICENSE](LICENSE).
