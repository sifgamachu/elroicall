# Account deletion

The web and native account settings link to `/delete-account/`. The public page
explains deletion and offers sign-in. The signed-in form requires the exact word
`DELETE` and acknowledgement that Apple/Google subscriptions must be managed in
the store. Deletion never runs just by opening a page or following a link.

## Authorization and cleanup

The `account-deletion` Edge Function verifies the bearer token through this
project's Auth `/user` endpoint, checks the token's exact user/session pair against
`auth.sessions`, and requires an authenticated AMR event within ten minutes.
Refreshing an old token is not reauthentication. Account identifiers, phone
numbers, bucket names, and file paths cannot be supplied by the browser.

The service-only `account_deletion_prepare` transaction pauses owned lesson
schedules, pending phone bookings, and earlier recurring calls to the currently
verified number; it ends PIN call grants and disables memory handoffs. A durable
deletion marker blocks new personal-data writes and new lesson jobs. Existing
preparation leases receive a bounded drain interval before storage is removed.
If the endpoint returns `202`, the page shows the wait and a Continue deletion
button. No background or ambiguous-request retries occur. Closing the page before
confirmation requires returning to finish.

Private scheduled audio is removed through the Storage API by owned job ID,
including all ten possible chunk names. This also covers uploads that never made
it into the job row. Shared `previews/` audio is excluded. Preparation workers
recheck status before and after uploading and remove uploads when a concurrent
pause/deletion wins. Other storage objects are included only when their
`owner_id` matches the authenticated account. Shared library films are never
automatically removed: publisher-owned shared assets require transfer before
deletion can finish.

The purge transaction deletes call/session records only where an exact call SID
was linked through an owned lesson, PIN access session, memory handoff, or phone
booking. Auth hard deletion cascades the account's preferences, verified number,
PIN salt/digest, notes/handoffs, reading progress, schedules/jobs, and deletion
marker. Global Auth logout happens immediately before hard deletion. If logout
succeeds but Auth deletion fails, the person must sign in again and finish; calls
remain paused and writes remain blocked. Success is never returned for a failed
storage, membership, purge, logout, or Auth operation.

A call already submitted may still ring. This flow does not claim to recall a
call already accepted by the telephone provider.

## Legacy scope

Earlier `callers`, phone-only `calls`/`call_sessions`, intakes, gifts, and church
records cannot be reliably assigned to an Auth account solely from its currently
verified phone number. Numbers can be shared or recycled. Those records are not
bulk-deleted by phone. The public deletion page provides the existing
`hello@elroicall.com` contact for a separate ownership-verified data request. This
is a limitation of the legacy data model, not an automatic retention promise.

## Membership prerequisite

`account_deletion_settings.revenuecat_required` defaults to **true** and is
inaccessible to browser roles. If required, deletion fails before pausing anything
unless the server has `REVENUECAT_SECRET_KEY`. A configured key is always used,
even if the flag is false.

Set the flag false only after verifying that the RevenueCat SDK has never been
enabled in distributed builds and no subscriber data exists for this deployment.
The current tracked release and CI workflows compile the purchase flow out and
show “Memberships are not on sale yet.” That evidence does not cover unknown
manual builds or independently created customer records.

Before distributing any build with a RevenueCat SDK key, including restore-only
or no-offerings builds, set `revenuecat_required=true` and verify server cleanup.
Simply configuring the SDK can create a customer before a purchase takes place.

Customer erasure uses RevenueCat's `DELETE /v1/subscribers/{Auth UUID}`. A `404`
means no customer exists. A valid `200` receipt with `deleted:true` means
asynchronous removal was accepted; the response and success page say so. The
service does not poll `GET /subscribers`, which may create a customer. Store
transactions and subscription cancellation remain with Apple/Google. Native
RevenueCat identity is detached before deletion to avoid SDK background refreshes
recreating the old customer.

## Deployment order and checks

Apply only the new CLI-generated migration
`20261231013334_account_deletion.sql`; historical hosted migration timestamps do
not all match local files. Review the migration against the deployed schema first.
It adds narrowly scoped service-only RPCs, with a SECURITY DEFINER helper solely
for checking the exact Auth session pair and a fixed-search-path trigger solely
for checking the deletion marker. It does not grant service_role broad access to
Auth tables.

Deploy `scheduled-calls` with its preparation cancellation checks before exposing
the deletion page. Deploy `account-deletion` with its handler-level verification
(`verify_jwt=false` in config), and explicitly resolve the membership prerequisite.
Then deploy the web/native build with the new page. No real account needs to be
deleted to verify unauthenticated/invalid-confirmation rejection. Validate the
complete destructive flow only with a deliberately created disposable test
account and explicit test authorization.

Focused verification:

```sh
node --experimental-strip-types --test app/tests/account-deletion.test.mjs app/tests/deletion-audio-race.test.mjs
node --test supabase/tests/account-deletion.test.mjs
```

The tests exercise authorization, stale/revoked sessions, untrusted destinations,
strict confirmation, ownership isolation, provider failures, accepted asynchronous
membership erasure, exact storage paths, in-flight audio cancellation, retry state,
database grants, write guards, and Auth cascades. They use local fakes/PGlite and
never send provider requests or delete live data.

References:

- [Supabase JWT claims](https://supabase.com/docs/guides/auth/jwt-fields)
- [Supabase Auth admin deleteUser](https://supabase.com/docs/reference/javascript/auth-admin-deleteuser)
- [Supabase Auth admin signOut](https://supabase.com/docs/reference/javascript/auth-admin-signout)
- [Supabase Storage remove](https://supabase.com/docs/reference/javascript/storage-from-remove)
- [RevenueCat customer endpoints](https://www.revenuecat.com/docs/api-v1/customers)
