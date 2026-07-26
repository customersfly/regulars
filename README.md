# customersfly.com

CustomersFly is a customer-retention system designed to help independent restaurants turn first-time guests into repeat customers.

## Tech Stack

- **[SvelteKit](https://svelte.dev)** (Svelte 5, runes) - framework and routing
- **[Tailwind CSS](https://tailwindcss.com)** (Tailwind v4) - styling
- **[shadcn-svelte](https://www.shadcn-svelte.com)** - UI components
- **[Better Auth](https://better-auth.com)** - authentication
- **[Drizzle ORM](https://orm.drizzle.team)** - database queries and migrations
- **[Neon](https://neon.com)** - serverless Postgres
- **[Resend](https://resend.com)** - email delivery
- **[Twilio](https://www.twilio.com)** - SMS delivery
- **[Cloudflare Workers](https://www.cloudflare.com/products/workers)** - deployment
- **[Cloudflare R2](https://www.cloudflare.com/products/r2)** - object storage (restaurant logos and assets)

## Developing

Once you've installed dependencies with `npm install`, start a development server:

```sh
npm run dev
```

## Building

To create a production version of your app:

```sh
npm run build
```

You can preview the production build with `npm run preview`.

> To deploy your app, you may need to install an [adapter](https://svelte.dev/docs/kit/adapters) for your target environment.
