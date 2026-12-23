# Vibe-to-Amplify Translator

**One line:** Take a vibe-coded app (Lovable, Bolt, Replit, v0, Cursor) and make it run properly on the new AWS Amplify — automatically, with proof it still works.

## What it does

A source-agnostic translator for vibe-coded apps. Input: any repository with a recognizable frontend, database, auth, storage and backend behavior. Output: an Amplify Gen 3 ready project — hosting config, Postgres 17 migrations, RLS policies, managed auth mapping, Data API usage, S3 storage mapping and a pull request.

The product is not limited to React or Supabase. Unsupported means no full automatic adapter yet, not rejected. Every repository gets an analysis and a translation plan; deterministic parts are automated, the rest is reported with a manual path.

## Architecture

Full architecture walkthrough (Eraser doc):

https://app.eraser.io/workspace/y5J7VXb7dBV3we18o4vz

Authoritative plan (scope, architecture, gates, demo):

- `docs/superpowers/plans/2026-12-21-final-hackathon-plan.md` — one golden path, verified migration, locked backend decisions, definition of done

Supporting implementation plans (detail only; the final plan wins on conflict):

- `docs/superpowers/plans/2026-12-20-plan-1-repo-analysis.md` — repo bootstrap, shared types, IR schema/validator, manifest-first fail-fast analyzer
- `docs/superpowers/plans/2026-12-20-plan-2-translation-emitters.md` — translator rule engine, LLM fallback, emitters (config, migrations, RLS, codemods, infra, PR)
- `docs/superpowers/plans/2026-12-20-plan-3-verifier-cli.md` — gates G0–G11, Runner CLI (`npx vibe2amplify apply`), uploads
- `docs/superpowers/plans/2026-12-20-plan-4-control-plane-samples.md` — Amplify-hosted control plane, sample apps, runbook
- `docs/superpowers/plans/2026-12-20-plan-5-hackathon-deliverables.md` — hackathon deliverables and final verification

## Hackathon

This project targets the AWS "Amplify Your Ideas" hackathon:

https://builder.aws.com/build/hackathons/f6996585-e410-3e91-911c-cffaf779e7ae/amplify-your-ideas

## Tooling

Node.js 24, pnpm workspaces, TypeScript (strict), vitest, ESLint, Next.js (App Router) for the control plane, AWS CLI v2 with the `aws amplifygen3` plugin, Zod for IR schema validation.

## Hard constraints (summary)

- Amplify backend: Postgres 17, managed Better Auth and Data API only. No arbitrary backend runtime, no realtime, no GraphQL, no workers, queues or cron.
- Hosting compute limits: 60s max per invocation, 10s middleware, 2 GB memory, 512 MB package, 6 MB request body.
- Basic plan (free tier): 2 backends per account; plan one platform backend plus at most one live demo target backend.
- Data API bodies max 1 MiB signed / 10 MiB unsigned; max response wait 60s.
- Credentials: the runner holds a scoped IAM role; the web app never holds AWS keys; jobs use one-time tokens; never use `service_role` from the CLI.
- Fail-fast rule: no clone/install/AST/LLM/translation/deploy for a deterministic hard blocker; emit reason codes + evidence + manual path.
- Determinism: frozen clock, seeded data, mocked externals, isolated env, pinned versions, temp-0 LLM, run-twice diff.

Full spec: `docs/spec.md`
