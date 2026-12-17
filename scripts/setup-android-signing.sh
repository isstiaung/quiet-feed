#!/usr/bin/env bash
#
# One-time setup for release builds of the Android app.
#
# Android only installs an update over an app signed with the same key, so
# every release has to be signed with one key that you keep. This script:
#
#   1. makes that key, with a random password nobody types or sees,
#      in a folder outside the repository;
#   2. backs both up to a private, versioned, encrypted S3 bucket of yours;
#   3. downloads the backup again and checks it opens and matches;
#   4. only then stores the key in GitHub, where the release workflow reads it.
#
#   AWS_PROFILE=<profile> AWS_REGION=<region> bash scripts/setup-android-signing.sh
#
#   --secrets-only   only step 4, from the files already on this machine
#                    (after restoring from the backup, or after the
#                    repository is recreated or made public)
#   --verify-only    only step 3
#
# Safe to run again: it never makes a second key, and never overwrites a
# backup that differs from the key on this machine. Nothing secret is
# printed, put on a command line or written inside the repository.
set -euo pipefail
umask 077

MODE=all
case "${1:-}" in
  "") ;;
  --secrets-only) MODE=secrets ;;
  --verify-only) MODE=verify ;;
  *) echo "Unknown option: $1" >&2; exit 1 ;;
esac

KEY_DIR="${QUIET_FEED_KEY_DIR:-$HOME/.config/quiet-feed/signing}"
KEYSTORE="$KEY_DIR/release.keystore"
PROPS="$KEY_DIR/keystore.properties"
BUCKET_FILE="$KEY_DIR/backup-bucket"
ALIAS=quietfeed
SECRETS="ANDROID_KEYSTORE_BASE64 ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_ALIAS"

need() { for tool in "$@"; do command -v "$tool" >/dev/null || { echo "Missing: $tool" >&2; exit 1; }; done; }
stop() { echo "$*" >&2; exit 1; }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# The password, read from the properties file into a variable. Never echoed.
password_from() { grep '^storePassword=' "$1" | cut -d= -f2-; }

# The certificate's SHA-256, which is public: it is how anyone checks that a
# download was signed with this key.
fingerprint() {
  QF_PW="$2" keytool -list -v -keystore "$1" -alias "$ALIAS" -storepass:env QF_PW 2>/dev/null \
    | awk '/SHA256:/ { print $2; exit }'
}

# --- 1. The key ---------------------------------------------------------

make_key() {
  if [ -f "$KEYSTORE" ] && [ -f "$PROPS" ]; then
    echo "Using the key already in $KEY_DIR"
    return
  fi
  if [ -e "$KEYSTORE" ] || [ -e "$PROPS" ]; then
    stop "Only one of the two key files is in $KEY_DIR. Restore the other from the backup; a new key can't update an installed app."
  fi
  mkdir -p "$KEY_DIR"; chmod 700 "$KEY_DIR"
  local pw
  pw="$(openssl rand -base64 30 | tr -d '/+=\n' | cut -c1-32)"
  [ "${#pw}" -eq 32 ] || stop "Couldn't make a password. Run this again."
  QF_PW="$pw" keytool -genkeypair -keystore "$KEYSTORE" -storetype PKCS12 -alias "$ALIAS" \
    -keyalg RSA -keysize 4096 -validity 10950 -dname "CN=Quiet Feed" \
    -storepass:env QF_PW -keypass:env QF_PW >/dev/null 2>&1 \
    || { rm -f "$KEYSTORE"; stop "keytool couldn't make the key."; }
  printf 'storePassword=%s\nkeyAlias=%s\n' "$pw" "$ALIAS" > "$PROPS"
  chmod 600 "$KEYSTORE" "$PROPS"
  echo "Made a new key in $KEY_DIR"
}

# --- 2. The backup ------------------------------------------------------

bucket() {
  if [ -f "$BUCKET_FILE" ]; then
    BUCKET="$(cat "$BUCKET_FILE")"
  else
    BUCKET="quietfeed-release-key-$(openssl rand -hex 4)"
    aws s3api create-bucket --bucket "$BUCKET" \
      --create-bucket-configuration LocationConstraint="$AWS_REGION" >/dev/null
    printf '%s\n' "$BUCKET" > "$BUCKET_FILE"
    echo "Made a backup bucket. Its name is in $BUCKET_FILE"
  fi
  # Repeated on every run, so a run that stopped halfway still ends locked down.
  aws s3api put-public-access-block --bucket "$BUCKET" --public-access-block-configuration \
    BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
  aws s3api put-bucket-versioning --bucket "$BUCKET" --versioning-configuration Status=Enabled
  aws s3api put-bucket-encryption --bucket "$BUCKET" --server-side-encryption-configuration \
    '{"Rules":[{"ApplyServerSideEncryptionByDefault":{"SSEAlgorithm":"AES256"},"BucketKeyEnabled":true}]}'
  aws s3api put-bucket-policy --bucket "$BUCKET" --policy \
    "{\"Version\":\"2012-10-17\",\"Statement\":[{\"Sid\":\"HttpsOnly\",\"Effect\":\"Deny\",\"Principal\":\"*\",\"Action\":\"s3:*\",\"Resource\":[\"arn:aws:s3:::$BUCKET\",\"arn:aws:s3:::$BUCKET/*\"],\"Condition\":{\"Bool\":{\"aws:SecureTransport\":\"false\"}}}]}"
}

# Uploads a file unless the same file is already there. A different file
# already there stops the run: that would be a second key.
upload() {
  local file="$1" name="$2"
  if aws s3api head-object --bucket "$BUCKET" --key "$name" >/dev/null 2>&1; then
    aws s3 cp --only-show-errors "s3://$BUCKET/$name" "$TMP/existing-$name"
    cmp -s "$file" "$TMP/existing-$name" \
      || stop "The backup already holds a different $name. Nothing was changed. If the backup is the right one, restore it over $KEY_DIR (see RESTORE.txt in the bucket)."
    return
  fi
  aws s3 cp --only-show-errors "$file" "s3://$BUCKET/$name"
}

back_up() {
  upload "$KEYSTORE" release.keystore
  upload "$PROPS" keystore.properties
  cat > "$TMP/RESTORE.txt" <<TEXT
Quiet Feed: Android release signing key

release.keystore     the signing key (PKCS12, alias "$ALIAS")
keystore.properties  its password and alias; store and key password are the same

To restore on a Mac:
  mkdir -p ~/.config/quiet-feed/signing && chmod 700 ~/.config/quiet-feed/signing
  aws s3 cp s3://<this bucket>/release.keystore ~/.config/quiet-feed/signing/
  aws s3 cp s3://<this bucket>/keystore.properties ~/.config/quiet-feed/signing/
  chmod 600 ~/.config/quiet-feed/signing/*
  echo <this bucket> > ~/.config/quiet-feed/signing/backup-bucket
Then, in the Quiet Feed repository, refill GitHub's copy:
  bash scripts/setup-android-signing.sh --secrets-only

Check it is the right key. The certificate's SHA-256 must be:
  $(fingerprint "$KEYSTORE" "$(password_from "$PROPS")")

Losing this key means updates can't install over existing copies of the app.
This bucket is private, versioned and encrypted; a deleted file can be
recovered from its previous versions.
TEXT
  aws s3 cp --only-show-errors "$TMP/RESTORE.txt" "s3://$BUCKET/RESTORE.txt"
}

# --- 3. Check the backup ------------------------------------------------

verify() {
  [ -f "$BUCKET_FILE" ] || stop "No backup yet: $BUCKET_FILE is missing."
  BUCKET="$(cat "$BUCKET_FILE")"
  aws s3 cp --only-show-errors "s3://$BUCKET/release.keystore" "$TMP/check.keystore"
  aws s3 cp --only-show-errors "s3://$BUCKET/keystore.properties" "$TMP/check.properties"
  cmp -s "$KEYSTORE" "$TMP/check.keystore" || stop "The backed-up key differs from the one on this machine."
  cmp -s "$PROPS" "$TMP/check.properties" || stop "The backed-up password file differs from the one on this machine."
  local theirs ours
  theirs="$(fingerprint "$TMP/check.keystore" "$(password_from "$TMP/check.properties")")"
  ours="$(fingerprint "$KEYSTORE" "$(password_from "$PROPS")")"
  [ -n "$theirs" ] && [ "$theirs" = "$ours" ] || stop "The backed-up password doesn't open the backed-up key."
  local code
  code="$(curl -s -o /dev/null -w '%{http_code}' "https://$BUCKET.s3.$AWS_REGION.amazonaws.com/release.keystore" || true)"
  [ "$code" = 403 ] || stop "The backup answered $code to a request with no login; it should refuse with 403."
  echo "Backup checked: same files, the password opens the key, and it is not public."
}

# --- 4. GitHub's copy ---------------------------------------------------

set_secrets() {
  [ -f "$KEYSTORE" ] && [ -f "$PROPS" ] || stop "No key in $KEY_DIR."
  [ -n "$(fingerprint "$KEYSTORE" "$(password_from "$PROPS")")" ] || stop "The password file doesn't open the key."
  local where=()
  if [ "$(gh api 'repos/{owner}/{repo}' -q .private)" = "false" ]; then
    # A public repository keeps the key in an environment that only version
    # tags can use, so a trial build from a branch can't read it.
    gh api -X PUT 'repos/{owner}/{repo}/environments/release' --input - >/dev/null <<'JSON'
{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}
JSON
    gh api 'repos/{owner}/{repo}/environments/release/deployment-branch-policies' -q '.branch_policies[].name' | grep -qx 'v\*' \
      || gh api -X POST 'repos/{owner}/{repo}/environments/release/deployment-branch-policies' -f name='v*' -f type=tag >/dev/null
    where=(--env release)
  fi
  # Sent on standard input, so the values never appear in a command line.
  base64 < "$KEYSTORE" | tr -d '\n' | gh secret set ANDROID_KEYSTORE_BASE64 ${where[@]+"${where[@]}"}
  password_from "$PROPS" | tr -d '\n' | gh secret set ANDROID_KEYSTORE_PASSWORD ${where[@]+"${where[@]}"}
  printf '%s' "$ALIAS" | gh secret set ANDROID_KEY_ALIAS ${where[@]+"${where[@]}"}
  if [ "${#where[@]}" -gt 0 ]; then
    # Copies stored for the whole repository are no longer read.
    for name in $SECRETS; do gh secret delete "$name" >/dev/null 2>&1 || true; done
    echo "GitHub has the key, in the 'release' environment (version tags only)."
  else
    echo "GitHub has the key, as repository secrets. This repository is private, and a free"
    echo "account can't lock the key to version tags there. After making it public, run:"
    echo "  bash scripts/setup-android-signing.sh --secrets-only"
  fi
}

# ------------------------------------------------------------------------

need keytool gh base64 cmp
gh auth status >/dev/null 2>&1 || stop "Run 'gh auth login' first."

if [ "$MODE" != secrets ]; then
  need aws openssl curl
  [ -n "${AWS_PROFILE:-}" ] || stop "Set AWS_PROFILE to the AWS command-line profile to use."
  [ -n "${AWS_REGION:-}" ] || stop "Set AWS_REGION, for example eu-west-1."
  export AWS_PROFILE AWS_REGION
fi

case "$MODE" in
  all) make_key; bucket; back_up; verify; set_secrets ;;
  verify) verify ;;
  secrets) set_secrets ;;
esac

cat <<DONE

Signing certificate SHA-256 (public; goes in the README and release notes):
  $(fingerprint "$KEYSTORE" "$(password_from "$PROPS")")

The key and its password are in $KEY_DIR and in the backup.
If both copies are lost, new releases can't update the installed app.
DONE
