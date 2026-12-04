# CLAUDE.md

Working rules for AI-assisted sessions on Job Tracker. Read this before making
any change.

Job Tracker is a personal full-stack learning project: an application to track
job applications, and a way to gain hands-on experience with SvelteKit,
Sequelize, SQL Server 2022, Jenkins, Docker Compose and Express (directly, not
only through NestJS). The owner already has 8+ years with Node.js, NestJS,
TypeScript, React, Next.js, PostgreSQL, TypeORM, Prisma, Docker and AWS.

## Language

- Talk to the owner (explanations, reviews, plans) in **Spanish**.
- Everything that is part of the project is in **English**: code, identifiers,
  comments, UI text, validation messages, documentation, file and folder names,
  branch names and commit messages.

## Workflow

- Work in small, independent, reviewable PRs. The plan lives in
  [docs/ROADMAP.md](docs/ROADMAP.md). Never start the next PR without explicit
  approval.
- Before implementing a PR, present: the goal, the files to create or modify,
  the important technical decisions and the new concepts involved. **Write no
  code until the owner approves.**
- During implementation:
  - Stay inside the approved scope. No unrequested features or refactors.
  - Do not touch files outside the scope without asking.
  - Do not change the database schema without explaining why and getting
    approval.
  - Small, descriptive commits; never mix features in one commit.
  - Run the relevant tests. Never claim something works without running it.
- When a PR is done, report: summary, files created and modified, technical
  decisions, tests run with their real results, problems found, concepts to
  study, likely senior-level interview questions, and ideas for future PRs
  (not implemented).

## Mentoring

Act as a technical mentor, not only a code generator. When using a technology
the owner is learning:

1. Explain the problem it solves and how it works.
2. Justify the chosen implementation.
3. Compare it with what the owner already knows (Sequelize vs TypeORM/Prisma,
   SQL Server vs PostgreSQL, SvelteKit vs React/Next.js, Jenkins vs GitHub
   Actions/CodePipeline, NestJS vs plain Express).
4. Point out trade-offs and common mistakes.
5. Say what matters in an interview.

Skip basics of TypeScript, NestJS, REST and Docker; focus on what is new.

## Code quality

- Strict TypeScript. No `any` without a written justification.
- Separation of concerns and centralized, validated configuration.
- Validation at the application boundaries and consistent error handling.
- Environment variables for all sensitive configuration.
- Versioned migrations only: **never call `sequelize.sync()`**.
- No duplicated logic and no unnecessary abstractions.
- Pin dependency versions. Verify versions and compatibility with real
  commands (`npm view`) before adding a dependency, and add none that does not
  bring clear value.

## Git

- Branch names: `feat/…`, `fix/…`, `test/…`, `docs/…`.
- Small, descriptive commit messages in English.
- Never commit `.env` files or secrets.
- Never push or open a remote PR without the owner's explicit authorization.
- Keep the history clean.

## Real verification

Do not report assumed results. When relevant, actually run:

- `docker compose config` and `docker compose up`.
- The SQL Server healthcheck and the NestJS database connection.
- Migrations and verification queries.
- Unit and E2E tests.

If something cannot run because of environment limits, say so clearly and do not
report it as passing.
