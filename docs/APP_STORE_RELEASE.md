# Elroi Calls — first store release

Updated December 31, 2026. The web app is available at https://elroicall.com/app/. Android and Apple simulator builds are test builds. The repository and current CI do not configure production distribution signing or submit to either store. Paid memberships remain disabled in the current build.

## What can be used today

| Experience                                          | Current status                                                                                                                                                |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser app on Android, iPhone, iPad, and computers | Live; use **Install app** for device instructions                                                                                                             |
| Android APK                                         | Debug test build; not a Play Store release                                                                                                                    |
| Apple simulator package                             | Runs in Xcode Simulator on a Mac; not an iPhone installation file or TestFlight release                                                                       |
| Messages                                            | Four existing public El Roi Calls videos                                                                                                                      |
| Bible study                                         | Complete 84-day plan, Scripture links, account progress and private reflections                                                                               |
| Genesis cinema                                      | Seven upcoming stories; actual films must be uploaded and published                                                                                           |
| Subscription                                        | Purchase and restore integration built; no prices or plans are on sale                                                                                        |
| Existing service                                    | Website, account, written reflection, phone number, scheduling, and dashboard remain connected; calling activation follows the existing service configuration |

## Publisher and organization accounts

The owner confirmed on December 31, 2026 that ElroiCall will operate under **Teregna LLC**, the existing registered company. Elroi Calls remains the app's display name, with its own branding, website, app records, and package identifier. The website's legal pages already identify Teregna LLC as the operator; the app footer and listing below use the same attribution.

Use **Teregna LLC's organization developer accounts** for this release. Reuse existing accounts where available and create a separate Elroi Calls app record within each account. Verify the account's legal entity name and organization status before signing agreements or submitting builds. If enrollment or an account conversion is needed, complete it for the existing company:

- Apple Developer Program: https://developer.apple.com/programs/enroll/
- Google Play Console setup: https://support.google.com/googleplay/android-developer/answer/6112435

Apple's legal seller should match the verified organization identity, **Teregna LLC**. Google Play's legal organization and payment profile must match that company; a developer display name does not replace the legal identity. Keep the existing developer display names unless the account holder specifically changes them. Authorized account administrators complete enrollment, verification, agreements, and any registration payments through the providers' secure settings.

Both projects use `com.elroicall.app`. Keep this identifier when creating the Elroi Calls store records; the company attribution does not require renaming the app or changing its package. Track each app's revenue and expenses separately in company bookkeeping.

This records the confirmed publisher choice and prepared listing, not a completed store submission, account verification, trade-name filing, or change to company registration. The formation jurisdiction is not established by the public company pages and must not be guessed in legal or store forms.

Company-name references: https://teregna.com/privacy and https://teregna.com/terms.

## Draft store listing

This copy describes the current free release. Replace the coming-soon sentence only after the films and paid plans are actually released.

| Field                    | Draft                                                                                                                                                      |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App name                 | Elroi Calls                                                                                                                                                |
| Publisher / legal operator | Teregna LLC; use the company's verified organization identity in both stores                                                                              |
| Product attribution      | A product of Teregna LLC                                                                                                                                  |
| Apple subtitle           | Watch, study & reflect                                                                                                                                     |
| Apple promotional text   | Make room for Scripture with Bible messages, an 84-day study journey, private reflections, and a connection to Elroi Calls. Genesis cinema is coming soon. |
| Apple keywords           | Bible,Scripture,study,Christian,faith,Genesis,reflection,prayer                                                                                            |
| Google short description | Bible messages, daily study, private reflections, and Elroi Calls.                                                                                         |
| Suggested category       | Education; confirm against the final release                                                                                                               |
| Website                  | https://elroicall.com/                                                                                                                                     |
| Support page             | https://elroicall.com/about/ — current contact: hello@elroicall.com; verify that this inbox is monitored                                                   |
| Privacy URL              | https://elroicall.com/privacy/                                                                                                                             |
| Terms URL                | https://elroicall.com/terms/                                                                                                                               |

### Full description

Make room for wonder. Elroi Calls brings Bible messages, study, and reflection together in one calm place.

WATCH AND REFLECT

Explore messages from the El Roi Calls channel. Open the related Scripture, continue into a companion study, or bring the passage into a written reflection.

A DAILY STUDY JOURNEY

Follow an 84-day Bible reading plan. Choose a day, read its passage, and mark your progress. Sign in to sync completed days and save private study reflections to your account. Guest reading progress stays on your device.

BIBLE CINEMA

Discover the upcoming Genesis collection, from creation to Joseph. Films will appear when they are published. Coming-soon entries include Scripture and study connections so you can begin reading today. Cinematic interpretations should be read alongside the biblical text.

YOUR ELROI CALLS SPACE

Use the same account to reach the existing Elroi Calls dashboard, preferences, saved notes, written conversation, and scheduling options. The guide is AI; the calling and reflection services are intended for adults 18 and older. The service is not a substitute for clergy, professional care, or emergency support.

The free message library and Bible study are available now. Elroi Plus member films and native store subscriptions are planned for a later release; no membership is currently on sale. Video playback, online Scripture sources, and account sync require an internet connection.

Elroi Calls is a product of Teregna LLC.

### Initial release notes

Introducing the Elroi Calls app: Bible messages, an 84-day study journey, private account reflections, and a home for the upcoming Genesis cinema collection.

## Screenshot capture plan

Capture real screenshots on the actual supported device sizes after the final build is installed. Do not upload the desktop web screenshot as a pretend iPhone screenshot.

1. Home: creation artwork, daily reading, messages, and the Watch–Study–Talk journey.
2. Watch: the published message library and video detail with companion Scripture.
3. Study: a real day in the plan and progress; use synthetic reflection text with no personal data.
4. Bible Cinema: visible **Coming soon** labels unless real films have been published.
5. Your space: a dedicated review account and its dashboard, with no real contact details.

Use App Store Connect and Play Console's current screenshot specifications at upload time. Age ratings must come from the actual questionnaires and available content, not from the marketing category.

## Required work before store submission

| Dependency                     | What still needs to be completed                                                                                                                                                                             |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Developer accounts and signing | Verify Teregna LLC's organization accounts and legal identity, create the Elroi Calls store records, and configure Android release/upload and Apple distribution signing                                      |
| Account deletion               | Build and verify an account-and-associated-data deletion flow in account settings and a public web deletion resource; the existing privacy email alone is not the complete store-required flow               |
| Device verification            | Run the smoke test below on physical Android, iPhone, and iPad devices; simulator compilation is not a device runtime test                                                                                   |
| Privacy declarations           | Review actual active providers, study/account data, user-written content, phone processing, and the configured purchase SDK; complete Apple's App Privacy and Google's Data safety forms accurately          |
| Support                        | Verify the existing support inbox and ensure the support page answers app questions                                                                                                                          |
| Review access                  | Prepare a dedicated reviewer account if private features need authentication; never publish credentials in this repository                                                                                   |
| Films                          | Publish media with appropriate rights, accurate passages, titles, and companion study; keep unreleased stories marked coming soon                                                                            |
| Paid plans, if included        | Final owner-approved prices and product terms, Apple/Google subscription products, RevenueCat offerings/keys/server verification, sandbox purchase and restore tests, and an actual available member catalog |

Account deletion is now implemented at `/delete-account/` and linked from account preferences. It validates recent sign-in and the current session, pauses future calls, cleans directly account-linked records and private audio, and deletes the Auth account. See [account-deletion.md](account-deletion.md) for the exact scope, retry behavior, and the separate ownership-verified request path for older phone-only records. The public deletion URL is `https://elroicall.com/delete-account/`. Validate the destructive path using an explicitly authorized disposable account before store submission; local tests do not establish store approval.

## Device smoke test

- Launch from the icon; move through Home, Watch, Cinema, Study, Calls, and Your space; test Android back and iPad rotation.
- Open a published message; check playback, captions where available, fullscreen, return to the study, and the direct YouTube fallback.
- Confirm upcoming Genesis stories have no play button. An unavailable private film must not expose a storage URL.
- Sign in with a test account; complete a day and save a synthetic reflection; sign out, sign in to a different test account, and confirm the first account's private data is absent.
- Visit account settings, dashboard, written reflection, and scheduling. Do not place a real call during a navigation smoke test.
- Disconnect and reconnect. The app shell may reopen, but video, Scripture links, and account sync must report their connectivity needs accurately.
- Verify password recovery returns through the website; verified universal links remain a separate signing/domain-association task.
- After memberships are configured, use store sandbox accounts to verify purchase, restore, cancellation/expiry, rejected access, and switching accounts.

## Testing the Apple simulator package

On a Mac with the supported Xcode and an installed iOS Simulator runtime, unzip `Elroi-Calls-Apple-Simulator.zip` to obtain `App.app`. Open and boot an iPhone or iPad simulator. Drag `App.app` into the simulator, or use:

```sh
xcrun simctl install booted /absolute/path/to/App.app
xcrun simctl launch booted com.elroicall.app
```

This package is built for iOS Simulator. Installing on a real iPhone/iPad or distributing with TestFlight requires an appropriately signed device build. Android's debug APK is likewise a test artifact, not a signed Play Store Android App Bundle. Test builds may use a different debug signing key between CI runs; do not assume they can update an older debug installation.

## References

- Apple enrollment: https://developer.apple.com/programs/enroll/
- Google developer setup: https://support.google.com/googleplay/android-developer/answer/6112435
- Google personal-account testing: https://support.google.com/googleplay/android-developer/answer/14151465
- Apple account deletion: https://developer.apple.com/support/offering-account-deletion-in-your-app/
- Google account deletion: https://support.google.com/googleplay/android-developer/answer/13327111
- Apple platform version information: https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information
- Apple home-screen instructions: https://support.apple.com/guide/iphone/bookmark-a-website-iph42ab2f3a7/ios
- Browser installation: https://web.dev/learn/pwa/installation-prompt

Implementation and membership configuration details are in [NATIVE_APP.md](NATIVE_APP.md).
