# Contributing to Qodex

Thank you for considering a contribution to Qodex.

## Getting started

1. Fork and clone the repository.
2. Install dependencies: `npm install`
3. Run the checks: `npm run check` (lint, type-check, tests, build)
4. Create a branch for your change.
5. Open a Pull Request.

## Development standards

- All authored executable source uses TypeScript (`.ts`) or TSX (`.tsx`).
- No authored `.js`, `.jsx`, `.cjs`, or `.mjs` source.
- Files and directories use `kebab-case`.
- Value identifiers use `camelCase`.
- Types, interfaces, classes, and React components use `PascalCase`.
- `SCREAMING_SNAKE_CASE` is prohibited for Qodex-owned identifiers.
- Use strict TypeScript.

## Package manager

npm is the primary maintainer package manager. `package-lock.json` is the canonical committed lockfile.

```bash
npm install
npm run lint
npm run check-types
npm run test
npm run build
```

## Source policy

The source-policy checker enforces file naming, identifier naming, and JavaScript prohibition. Policy failures block Pull Requests.

## Internal documentation

The `internal/` directory is private and gitignored. Do not force-add it to Git, publish it to npm, or include it in releases.
