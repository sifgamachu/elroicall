#!/usr/bin/env bash
# Run from app/android. Keep failed builds failed; retry only known repository
# HTTP errors, including the Maven Central 429 seen in the November native build.
set -euo pipefail

native_log_dir=build/native-build-logs
mkdir -p "$native_log_dir"

retryable_download_failure() {
  local log_file="$1"
  local download_errors repository_url gradle_error wrapper_error

  # A compiler/resource/test failure must not be retried even if another task
  # happened to encounter a temporary repository error in the same build.
  if grep -Eiq 'Compilation failed|Compilation error|Android resource linking failed|Manifest merger failed|There were failing tests|Could not find [[:alnum:]_.-]+:' "$log_file"; then
    return 1
  fi

  download_errors=$(grep -E 'Could not (GET|HEAD) |Server returned HTTP response code:' "$log_file" || true)
  [[ -n "$download_errors" ]] || return 1

  repository_url='https://(repo[.]maven[.]apache[.]org|repo1[.]maven[.]org|dl[.]google[.]com|plugins[.]gradle[.]org|services[.]gradle[.]org|downloads[.]gradle[.]org)/'
  gradle_error="Could not (GET|HEAD) '${repository_url}[^']*'[.] Received status code (429|500|502|503|504) "
  wrapper_error="Server returned HTTP response code: (429|500|502|503|504) for URL: ${repository_url}"

  # Every reported download failure must qualify. A missing dependency, denied
  # access, an unknown host, or a mixed 429/404 failure should stop immediately.
  ! grep -Evq "${gradle_error}|${wrapper_error}" <<< "$download_errors"
}

for attempt in 1 2 3; do
  log_file="$native_log_dir/attempt-$attempt.log"
  printf 'Android build attempt %s/3\n' "$attempt"

  set +e
  ./gradlew --no-daemon --console=plain --max-workers=2 assembleDebug 2>&1 | tee "$log_file"
  pipeline_status=("${PIPESTATUS[@]}")
  set -e

  if (( pipeline_status[1] != 0 )); then
    printf 'Could not save Android build diagnostics.\n' >&2
    exit "${pipeline_status[1]}"
  fi

  gradle_status=${pipeline_status[0]}
  if (( gradle_status == 0 )); then
    exit 0
  fi

  if (( gradle_status >= 128 )) || ! retryable_download_failure "$log_file"; then
    printf 'Android build failed (exit %s); this failure will not be retried.\n' "$gradle_status" >&2
    exit "$gradle_status"
  fi

  if (( attempt == 3 )); then
    printf 'Repository downloads still failed after 3 attempts (exit %s).\n' "$gradle_status" >&2
    exit "$gradle_status"
  fi

  delay_seconds=$((attempt * 20))
  printf 'Temporary repository HTTP failure; retrying in %s seconds using the existing Gradle cache.\n' "$delay_seconds"
  sleep "$delay_seconds"
done
