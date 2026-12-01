This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

Connect `jaehjung0102/careit` to Vercel and set the Root Directory to `web`.

Add these variables to Preview and Production. Copy their values from the shared development Supabase project; never add a `service_role` key or database password.

```text
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
```

For demo voice transcription on iPhone and Android, also set `OPENAI_API_KEY` in the Vercel project's server environment variables for both Preview and Production. Keep this variable out of the `NEXT_PUBLIC_` namespace and never commit its value. After changing environment variables, redeploy the relevant deployment. Supported browsers record audio with `MediaRecorder` (MP4, WebM, or Ogg) and send it to the same server transcription endpoint. Voice recording uses anonymous Supabase authentication, sends the temporary recording to OpenAI for Korean transcription, and does not save the audio or transcript to Supabase. Use only fictional demo data until the team agrees on a real-data policy.

Deploy `main` to Production. Pull requests may use Preview deployments, but the shared mobile QA URL must always point to the Production deployment from `main`.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
