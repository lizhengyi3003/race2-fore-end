# Candidate preparation and manual promotion

This document describes the source contract. It does not attest that this branch is merged,
that an isolated preview resource exists, or that the live deployment has this source identity.

## Target configuration

- Repository: `lizhengyi3003/race2-fore-end`, production source branch `main`.
- Worker: `race-fore-end`; account `d08d42f9b1e53cc1648cdc9c1eab5a0e`.
- Custom Domain: `https://assess.feichuan.ltd`; production has no workers.dev fallback.
- `BACKEND_ORIGIN`: `https://assess-api.feichuan.ltd`.
- Browser API: same-origin `/api/v1`. `/api/*`, `/admin` and `/admin/*` stream to the backend;
  authenticated SSE remains streamed, API responses are not cached. Hash-named static assets have
  a one-year immutable cache policy.
- Production retains `workers_dev: false` and `preview_urls: false`.
  A separately approved preview Worker uses its own active workers.dev endpoint; production is unchanged.
- `version_metadata.binding` is exactly `WORKER_VERSION`. `/healthz` returns status, service and
  the server-bound `git-<full source SHA>` revision with `Cache-Control: no-store`. A query parameter
  cannot set the revision. This is frontend health, not backend/business acceptance.

## One build, immutable identity

`Frontend CI` runs on every push to `main` or `dev`, including documentation-only and
dependency-maintenance configuration changes. Push path filters are intentionally absent:
a documentation-only main commit still needs its own candidate, because the resolver rejects
an older candidate once main advances. Dev documentation pushes also run validation, but dev
artifacts remain ineligible for promotion. Pull request and manual CI triggers, the branch scope,
and the dependency-maintenance mechanism are unchanged. No successful CI run publishes automatically.
CI runs the unchanged main dependency lock install, the main workflow's production dependency audit, lint,
Worker/domain configuration tests and offline release-contract regressions,
one frontend build and local Wrangler dry-run. It packages the actual Worker module, normalized
Wrangler config, package manifests/lock and static assets without rebuilding in the publisher.
The generated asset stamp hashes the actual assets; the manifest records the file inventory,
payload SHA-256, source config hash, source SHA, CI run/attempt, workflow ref and toolchain.
GitHub's immutable artifact archive digest is checked separately from the payload digest.

Successful main-push CI invokes only candidate verification. `workflow_run` and PR/feature CI
never upload to Cloudflare automatically. A PR/feature artifact is useful for checks but is
rejected by the production resolver, which requires successful `Frontend CI` from a same-repository
main push, its exact attempt, main workflow ref and source SHA equal to current main.

Manual promotion requires explicit `ci_run_id`, `ci_run_attempt`, `artifact_id`, `artifact_digest`
and `payload_sha256`. Wrong or ambiguous identity, expired artifacts, unsafe archive paths,
tampered files/stamps/config and unsupported config keys must fail before publication.
Deploy uses the packaged Wrangler version, `--no-bundle`, and the same assets/Worker payload.
It records the exact provider version ID returned by that upload, verifies the `git-<SHA>` tag,
manifest-linked commitment, `WORKER_VERSION` and upstream bindings, and active deployment ID.
It never identifies the upload by assuming the newest version is ours.
The provider message is exactly `race3:v1:sha256:<64 hex>` (80 UTF-8 bytes), not a truncated tuple.
It commits to canonical JSON containing schema 1, the full verified release identity (including
source SHA, run/attempt, artifact ID/archive digest and payload digest), and the canonical manifest
SHA-256. The manifest retains build/run/payload identity; the receipt retains the complete release
tuple, manifest hash and exact provider message. Artifact ID/archive digest are known after CI
packaging and are bound in this receipt commitment, without modifying the immutable build manifest.
Upload and provider readback require the identical commitment and full `git-<SHA>` tag; production
also requires the reviewed preview receipt to contain that same complete provenance commitment.

The publisher checks that the candidate is still current `main` when verification starts and again
after all read-only provider preflight calls, immediately before invoking Wrangler. A detected move
fails the run and records `failed-needs-review` without invoking Wrangler. GitHub ref reads and a
Cloudflare upload are separate operations, so this workflow cannot atomically lock `main` across
the final check and upload. A strict no-movement release window still requires an externally
enforced `main` freeze during the approved manual run; the existing concurrency group serializes
publisher runs only. This source change does not modify branch rules or repository settings.

## Source-only isolated preview contract

Preview/production remain separate manual phases, with repository flags `RACE3_PREVIEW_ENABLED`
and `RACE3_PRODUCTION_ENABLED` unset until the respective authority approves the stage.
The future preview must already exist: an approved `race-fore-end-preview…` Worker, HTTPS
`RACE3_PREVIEW_URL` under its workers.dev hostname, and `RACE3_PREVIEW_BACKEND_ORIGIN` distinct
from both production upstreams. Origin comparison normalizes the HTTPS scheme, lowercase host
and effective port (443 by default), and writes the normalized origin into preview configuration.
Case/default-port equivalents of either production origin are rejected, along with invalid ports,
credentials, whitespace/control characters, path/query/fragment ambiguity and malformed authority.
The workflow must not provision a Worker implicitly.
The existing production config keeps the `assess.feichuan.ltd` Custom Domain route. Only Worker
name, upstream, routes (empty for preview) and `workers_dev` may differ: the
production candidate keeps `workers_dev: false`, while only the approved preview Worker uses
`workers_dev: true`. All other config, including `preview_urls: false` and `WORKER_VERSION`,
and all payload bytes stay identical. Provider readback must match the phase-specific endpoint policy.
The source contract requires the configured preview URL to be HTTPS on port 443 and its full host
to equal `<preview-worker>.<account-subdomain>.workers.dev`. The account subdomain must match the
provider's read-back `subdomain` field for the already-existing preview Worker. Prefix/suffix
hostname matches and non-default ports are rejected. Static and health checks must finish at the
exact requested URL; cross-host and path-changing redirects cannot produce a successful receipt.
The preview receipt binds that exact Worker name and URL to the provider-reported subdomain, and
production verifies the same approved name/host before accepting the receipt. The preview Worker
must have no associated Custom Domains before upload; a second provider readback must still show
none after upload. Any non-empty list fails the preview receipt.
An active preview-worker origin can be checked without enabling production version URLs.
Preview endpoints are public unless separately approved access controls protect them.

The preview receipt must bind the exact release identity and successful provider-version,
binding, active-deployment, static-stamp and revision/no-store health checks. Production requires
that fixed receipt artifact ID/digest and explicit `preview_reviewed`, plus the production gate.
It checks the production Custom Domain's supported `hostname`, `service` and `environment`
fields (`assess.feichuan.ltd`, `race-fore-end`, `production`). `enabled` is checked only on the
separate workers.dev subdomain policy object, never assumed on a Custom Domain.
Neither phase is authorized by this source PR.
Real backend/login/model/dashboard acceptance needs its own approved environment and probe window;
frontend health or a control-plane receipt does not establish business E2E success.

## Publisher and access boundary

Use `Deploy Cloudflare` as the sole normal publication path. `npm run deploy` intentionally fails;
local `npm run build`, `npm run preview` and dry-run are validation only. No documented local
rebuild/upload path can claim the identity of a reviewed immutable candidate.
The publish environment needs an account-owned `CLOUDFLARE_API_TOKEN` restricted to the approved
Worker/zone operation and matching account ID; never put values in source, reports or CI logs.
The publication script removes the Cloudflare token from GitHub CLI child environments and removes
GitHub tokens from the Wrangler child environment; each external CLI receives only its required
credential.
This contract does not approve setting tokens, gates, permissions, environments or Cloudflare
Workers Builds. External administrators and other credentials cannot be fenced by YAML concurrency.
Review competing publishers and environment protection in a separately authorized release window.

## Failure and rollback

Retain the previous verified provider version, immutable release, exact upload/deployment receipts,
and pre/post binding/domain configuration. A failed upload may have partial cloud writes:
record `failed-needs-review`; do not blindly retry, infer success, or auto-rollback.
The normal resolver requires candidate SHA to equal current main and has no general replay-old-
artifact entry point. Separately authorize either switching to a retained verified provider version
with matching route/binding review, or reverting main to create a new checked candidate.
Connected data, databases and external resources are not restored by changing Worker code.
Historical assets with unproven provenance remain unproven; never backfill a source SHA for them.

The older `intellicore-worker/` directory is historical; the target gateway is `site-worker.js`.

References: [Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/),
[version metadata binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/version-metadata/).
