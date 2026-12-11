# Consumer Release Gates

## Before Staging

- lint, typecheck, build
- backend compatibility verified
- `npm run validate:release`

## Before Production

- staging smoke complete
- auth/session verified
- runtime-backed home and devices flows verified

## Blockers

- failing build or typecheck
- broken auth/session handling
- broken device sync or notification boot path

## Current baseline and evidence

See [Consumer OS current release baseline](CONSUMER_OS_CURRENT_RELEASE_BASELINE.md). The composite `npm run validate:release` includes the existing release-closure smoke. The explicit interaction, command truth and voice lifecycle CI steps supplement it. Automated gates cannot replace authenticated operational acceptance. Record release evidence against exact commits and environment before public rollout.
