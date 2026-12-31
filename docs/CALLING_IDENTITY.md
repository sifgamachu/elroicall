# Nickname, calling PIN, and call limits

The database and calling-profile work was introduced on 11 September 2026. A read-only check on 30 December 2026 confirmed `call-access` version 2, `scheduled-calls` version 6, and the legacy `voice` version 27 are active. The dashboard and `call-access` profile API support nickname and six-digit PIN setup/reset. Phone enforcement remains off in `calling_security_settings` until the secure voice deployment and provider configuration are complete. The website explicitly reports this pending state.

## Member experience

- Preferences → Your nickname & calling PIN. Names need not be globally unique. PINs have exactly six digits, including leading zeroes; obvious repeated or sequential values are rejected. The PIN is separate from email/SMS website sign-in and from a one-time Saved notes code.
- A signed-in account can set or reset its own PIN. Calling also requires the account's verified number. A reset replaces the hash and invalidates existing calling grants.
- With phone enforcement active, a first guest hears a ten-minute budget and the notice that signup, a verified calling number, nickname and PIN are required before the second call. Pressing 1 accepts the first guest call. Prior legacy call history counts as a previous call. Signup does not itself purchase a subscription.
- Returning members hear their selected 5/10/15-minute budget and enter their PIN with the phone keypad. Scheduled learning calls use the schedule's duration. The nickname and personal context are used only after successful verification. An unprepared account receives dashboard setup instructions.
- Three wrong entries end that call's verification. Five failures across calls lock the identity for 15 minutes. A signed-in dashboard reset clears the lock. Silence does not admit a caller. Unknown or unavailable verification ends the call without loading personal context.

## Security and duration

`call-access` validates the bearer token with Supabase Auth on each request and derives ownership from that response. It accepts only explicit confirmed saves with a current revision. Credential tables and RPCs are service-only with RLS and explicit grants. Hashes, salts and PINs are never returned to the browser.

PIN storage uses PBKDF2-SHA256 (210,000 iterations), a random 128-bit salt, account ID and the existing server-held service-role key as a pepper. Rotating that key requires users to reset their PIN; this dependency must be considered during key rotation. No PIN is logged by this code, inserted into model messages, or sent in a callback URL. Twilio receives keypad digits in the signed webhook and may retain them in provider operational records. Do not log webhook bodies.

The shared guard verifies Twilio's signed URL/form and retrieves the live Call resource to check account, CallSID, direction, from/to numbers and status. Each admission binds to one call, current phone ownership and PIN revision. A random relay token protects WebSocket setup; transfers and reconnects retain the same deadline. Subsequent model turns and a 15-second quiet-call check revalidate access. The carrier's Call `TimeLimit` enforces the duration even if the socket disconnects. ConversationRelay emits a one-minute reminder and stops at expiry. Narrated lessons enforce the same deadline before each audio segment.

Temporary admission rows are removed by hourly cleanup after expiry plus one day. A used first-guest pass retains a hash of the number and CallSID to enforce the one-guest-call rule. Account deletion cascades the PIN and member admission rows. One-time phone ownership/booking confirmation calls remain separate verification flows; this PIN guard protects conversations and narrated lessons.

## Deployment and activation

1. Confirm the calling-identity schema is present. It is already applied on the live project as migration `20260911024113_caller_identity`, while the checkout filename is `20260911022309_caller_identity.sql`. Do not blindly replay historical migrations or run an unreviewed full database push. Keep `calling_security_settings.enabled=false` during preparation.
2. Deploy `call-access` with `index.ts`, `service.ts`, `deno.json`, and shared `call-identity.ts`, `providers.ts`, `scheduling.ts`. The function implements its own Auth validation; platform `verify_jwt=false` permits CORS preflight while unauthenticated data requests return 401.
3. Deploy the updated `scheduled-calls` with shared `call-guard.ts` and `call-identity.ts` alongside its existing dependencies. This does not enable outbound delivery.
4. In Supabase Functions Secrets, ensure the existing `VOICE_ROUTE_TOKEN`, `ANTHROPIC_API_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_FROM_NUMBER` are configured. The current legacy voice source contains embedded credentials: never commit or redeploy those constants. Credential entry must happen in the provider's secure interface, not chat.
5. Retrieve the current native `voice` source into memory and sanitize its two known credential assignments before any output or filesystem write. `sanitizeLegacyVoiceCredentials` rejects changed assignments, duplicate copies of the removed values, and unexpected credential literals. Use the pinned preparation procedure below to apply `patchVoiceScheduling`, then `patchVoiceContinuity`, then `patchVoiceCallingIdentity`. Each rejects changed anchors. Preserve the existing route token and Twilio webhook configuration.
6. Enable `calling_security_settings.enabled=true` only after the safe guide is deployed. Then conduct an explicitly authorized real-number test of first call, repeat call, correct/incorrect PIN, timeout and selected duration. No production calls, messages or guest-pass claims were made while developing this release. Update the pending activation copy in the privacy page after activation.

The existing phone service is still version 27 pending credential configuration. The Supabase connector has no secret-management operation. The CLI supports `secrets set --remote=<project-ref> --env-file <private-file>`, but the current workspace has no authenticated CLI session. Use the provider's signed-in Secrets screen, or a separately authenticated CLI with a private file outside the checkout; never place values in command arguments, chat, logs, or Git. No credential values were retrieved through the CLI, and no secrets or calling switches were changed during this preparation.

`PHONE_BOOKING_VOICE_ENABLED`, `VOICE_CONTINUITY_ENABLED`, scheduled delivery, OpenAI narration credentials, and SMS Auth remain separate activation tasks documented in `PHONE_SCHEDULING.md` and `AUTH_SIGN_IN.md`.

## Prepared voice package — 30 December 2026

The complete native version 27 source was inspected, sanitized in memory, and used to build a private local package. The full source is deliberately outside the repository. The package contains seven files: `voice/index.ts`, `voice/phone-scheduling.ts`, `voice/continuity.ts`, `_shared/call-guard.ts`, `_shared/call-identity.ts`, `_shared/providers.ts`, and `_shared/scheduling.ts`. It retains the legacy ConversationRelay service, figures, gifts, transfers, and Daily Well routes; the repository's helper fragments are not a replacement entrypoint.

| Check | Reviewed value |
|---|---|
| Project | `mkocnufwmsfchivfbhuf` |
| Deployed source version | `voice` version 27 |
| Canonical sanitized source SHA-256 | `2b93ec03e132abcc499bbe18d97e4ad927178cfe7320a50cf582248b5b650987` |
| Assembled entrypoint SHA-256 | `5c5b56d09dc084f4a0095799222f878109dbebcf17f9ccf070474d3ff1311ae9` |
| Native deployment entrypoint | `voice/index.ts` |
| Upload payload | Seven source files, all listed and individually hashed in `manifest.json` |
| Platform JWT verification | `false`, matching the existing Twilio/WebSocket endpoint |
| Deployment and activation | Not performed |

`scripts/prepare-voice-release.mjs` accepts only credential-free input matching the reviewed version and canonical checksum. It creates a new private directory outside the checkout, refuses an existing output directory, and records the complete file list and checksums. It cannot deploy or enable calling. Before a future deployment, retrieve the live version again; if it is no longer 27, stop and review the new source instead of passing an old snapshot as current.

```sh
node scripts/prepare-voice-release.mjs /private/sanitized-voice.ts 27 /private/new-voice-release
npx --yes deno@2.9.10 check --no-config /private/new-voice-release/voice/index.ts
node --experimental-strip-types scripts/check-voice-release.mjs /private/sanitized-voice.ts /private/new-voice-release/voice/index.ts
```

These paths are placeholders for private local files. The sanitized input uses environment-variable lookups, not placeholder credential strings. After secure configuration and a fresh live-version check, the deployment mechanism is the Supabase function API with the seven exact manifest files, `name=voice`, `entrypoint_path=voice/index.ts`, and `verify_jwt=false`. Keep enforcement off during that deployment. The active legacy Daily Well schedule must not be modified as part of preparing this release.

### Required configuration before deployment or activation

| Setting | Current evidence and requirement |
|---|---|
| `VOICE_ROUTE_TOKEN` | Configure securely with the existing route-token value so Twilio webhooks and cron URLs continue to match. Presence in Functions Secrets has not been verified. The candidate rejects an empty value. |
| `ANTHROPIC_API_KEY` | Configure a valid existing provider key securely. The legacy embedded fallback is removed; availability as a function secret is unverified. |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | Portal version 6 readiness checks report both unconfigured. Set them securely before enabling verified calling or outbound delivery. |
| `TWILIO_FROM_NUMBER` | Portal reports a configured caller number. Preserve the existing number; this does not imply the account and token are configured. |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Standard server-side function settings used by the existing service. Preserve them and never expose the service key to clients. |
| `calling_security_settings.enabled` | Currently `false`. Enable only after the secure package and required carrier settings are deployed and a real-number test is explicitly authorized. |
| `OPENAI_API_KEY` and lesson delivery | Scheduled-call readiness reports narration unavailable and the lesson service disabled. These are separate from the legacy conversation provider. Configure before narrated scheduling is activated. |
| `PHONE_BOOKING_VOICE_ENABLED`, `VOICE_CONTINUITY_ENABLED` | Separate feature gates. Enable only after the corresponding adapter and backend are ready. |

Google OAuth and Supabase Phone Auth are also separate provider settings. Configuring voice secrets does not enable either sign-in method.

## Verification

On 30 December 2026, the complete assembled candidate passed Deno 2.9.10 type checking. All 36 targeted application tests for calling identity, phone scheduling, and continuity passed, along with six new credential/source-safety tests. Seven offline checks against the full assembled function confirmed unchanged legacy health and initial relay behavior with enforcement off, rejected missing/wrong/empty route credentials, rejected unsigned enforced webhooks before private context, closed a WebSocket without a call-bound grant, and failed closed when the security configuration was unavailable. All service requests in those assembled-function checks were mocked; no real call, SMS, AI request, or database mutation occurred.

Run the safety tests with `node --test scripts/voice-source-safety.test.mjs`. The targeted application tests are `app/tests/call-identity.test.mjs`, `app/tests/phone-booking.test.mjs`, and `app/tests/continuity.test.mjs`. These checks establish preparation readiness, not production activation or successful real-number delivery.

Provider references: [Twilio Call update and TimeLimit](https://www.twilio.com/docs/voice/api/call-resource), [Twilio keypad Gather](https://www.twilio.com/docs/voice/twiml/gather), [Supabase function authentication](https://supabase.com/docs/guides/functions/auth-headers).
