# Native build reliability

The native workflow builds the existing Capacitor app as an Android debug APK
and an unsigned iPhone/iPad simulator app. It does not publish to either store.

## Dependency download recovery

The November 27 Android job failed while Maven Central returned HTTP 429 during
Gradle dependency resolution. The native workflow now caches npm and Gradle
dependencies. Android uses at most two Gradle workers and retains downloaded
dependencies between attempts.

`scripts/native-android-build.sh` runs `assembleDebug` at most three times, waiting
20 seconds and then 40 seconds. It retries only recognized HTTPS dependency
download failures from the configured public repositories with HTTP 429, 500,
502, 503, or 504. Compiler, resource, test, interrupted, unknown-host, denied, and
missing-dependency failures stop immediately. A failed final attempt remains a
failed job with its original exit code. Each attempt's log is retained in the
Android build diagnostics artifact for seven days.

Run the isolated retry checks without downloading an SDK or contacting a service:

```sh
node --test scripts/native-android-build.test.mjs
```

The fixtures exercise the real shell runner with a simulated Gradle executable
and replace only the delay command. They verify recovery, bounded retries, exit
status preservation, and immediate failure for permanent errors.

## Artifact checks

Before upload, Android verifies the APK archive and debug signature, the
`com.elroicall.app` application ID, compiled classes, manifest, and bundled web
entry point. Apple verifies the app executable, bundle identifier, simulator
platform, bundled web entry point, and ZIP integrity. Both downloads include a
SHA-256 checksum alongside the original artifact filename.

The workflow builds web assets once per platform and syncs only that native
target. Newer runs on the same ref cancel outdated native builds. Android and
Apple jobs have 30- and 45-minute limits respectively.

These checks validate test-package construction. A fresh successful GitHub run
and physical-device tests are still needed to verify a release.

## Store distribution configuration still needed

At this revision, `app/android/app/build.gradle` has no release signing
configuration and uses version code 1. The Apple project uses automatic signing
but has no development team configured. The workflow intentionally passes
`CODE_SIGNING_ALLOWED=NO` and builds for the simulator.

Signed distribution therefore still needs the publisher's Apple/Google account
access, application records for `com.elroicall.app`, an Android upload key, and
Apple team/signing credentials or profiles. Configure those through the
appropriate account and CI secret stores; never commit keys or passwords.
Version/build numbers must match the existing store records before uploading.
See `APP_STORE_RELEASE.md` for the remaining release work.
