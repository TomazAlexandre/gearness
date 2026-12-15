# Releasing

Releases are automated with release-please and published to npm with provenance. The current version lives in
`.release-please-manifest.json`; `release-please-config.json` keeps the project on the 0.x line until a deliberate
1.0 (`feat:` bumps the minor version, `fix:` the patch).

1. Merge pull requests into `main` using Conventional Commit titles (`feat:`, `fix:`, `docs:`…).
2. release-please opens (and keeps updating) a release PR with the version bump and CHANGELOG.
3. Merging that PR tags the release, publishes `gearness` to npm and moves the floating major tag (`v1`) used by
   `uses: TomazAlexandre/gearness@v1` and `npx gearness@1`. The `v0` tag stays on 0.9.1 for anyone still pinned to it.

Requirements:
- npm **trusted publishing** configured for the package (npmjs.com → `gearness` → Settings → Trusted publishing →
  GitHub Actions, repository `TomazAlexandre/gearness`, workflow `release.yml`). No npm token is stored in GitHub.
- Under **Settings → Actions → General**, "Allow GitHub Actions to create and approve pull requests".

## Release candidates and 1.0

The road to 1.0 goes through release candidates published on the npm `next` dist-tag:

1. Squash-merge a pull request whose commit message has the footer `Release-As: 1.0.0-rc.1` (put it in the extended
   description of the merge dialog). release-please opens a release PR for exactly that version.
2. Merging that PR publishes `gearness@1.0.0-rc.1` on `next`: `npm install gearness` still gets the latest stable
   version, `npx gearness@next` gets the candidate. The floating major tag does not move. On GitHub, check that the
   release is marked as a pre-release.
3. While on a candidate, choose every release with a `Release-As:` footer (`1.0.0-rc.2`, …). Without it,
   release-please computes the next version from the candidate and may skip 1.0.0: if a release PR proposes a version
   you did not choose, do not merge it.
4. The stable release is a commit with `Release-As: 1.0.0`. It is published as `latest` and creates the floating `v1`
   tag. The squash-merge description box is easy to get wrong, so the reliable way is an empty commit on `main`:
   `git commit --allow-empty -m "chore: release 1.0.0" -m "Release-As: 1.0.0"`.
5. For a future major (2.0.0): bump `MAJOR` in `src/meta.ts` (the version written into hooks and the CI workflow that
   `init` creates) and replace `@v1` / `gearness@1` in README.md, README.pt-BR.md, this file and docs/eval.md.

Before merging a release PR, run locally:

```bash
npm ci && npm run typecheck && npm test
node dist/cli.js lint && node dist/cli.js doctor --ci
npm pack --dry-run   # check the files that will be published
```
