#!/usr/bin/env bash
#
# One-time setup for release builds of the Android app.
#
# Android only installs an update over an app signed with the same key, so
# every release has to be signed with one key that you keep. This creates
# that key (or takes one you already have) and stores it in the GitHub
# repository's "release" environment, which only version tags may use and
# where the release workflow reads it.
#
#   bash scripts/setup-android-signing.sh [path/to/keystore]
#
# Run it in your own terminal: it asks for a password. Nothing is printed
# or written to the repository.
set -euo pipefail

KEYSTORE="${1:-$HOME/quiet-feed-release.keystore}"

for tool in keytool gh base64; do
  command -v "$tool" >/dev/null || { echo "Missing: $tool" >&2; exit 1; }
done
gh auth status >/dev/null 2>&1 || { echo "Run 'gh auth login' first." >&2; exit 1; }

if [ -f "$KEYSTORE" ]; then
  echo "Using the existing keystore at $KEYSTORE"
  read -r -p "Key alias in it [quietfeed]: " ALIAS
  ALIAS="${ALIAS:-quietfeed}"
  read -r -s -p "Its password: " PASS; echo
  export PASS
  keytool -list -keystore "$KEYSTORE" -alias "$ALIAS" -storepass:env PASS >/dev/null \
    || { echo "That password or alias doesn't open the keystore." >&2; exit 1; }
else
  ALIAS=quietfeed
  read -r -s -p "Choose a password for the new key (6 or more characters): " PASS; echo
  read -r -s -p "Type it again: " AGAIN; echo
  [ "$PASS" = "$AGAIN" ] || { echo "The passwords don't match." >&2; exit 1; }
  [ "${#PASS}" -ge 6 ] || { echo "Too short." >&2; exit 1; }
  export PASS
  keytool -genkeypair -keystore "$KEYSTORE" -storetype PKCS12 -alias "$ALIAS" \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass:env PASS -keypass:env PASS -dname "CN=Quiet Feed" >/dev/null 2>&1
  chmod 600 "$KEYSTORE"
  echo "Created $KEYSTORE"
fi

# The environment, limited to tags like v1.2.3. On a free account GitHub only
# allows environments on public repositories.
ENVIRONMENT=release
gh api -X PUT "repos/{owner}/{repo}/environments/$ENVIRONMENT" --input - >/dev/null <<'JSON' \
  || { echo "Couldn't create the '$ENVIRONMENT' environment. On a free account the repository has to be public first." >&2; exit 1; }
{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}
JSON
gh api "repos/{owner}/{repo}/environments/$ENVIRONMENT/deployment-branch-policies" -q '.branch_policies[].name' | grep -qx 'v*' \
  || gh api -X POST "repos/{owner}/{repo}/environments/$ENVIRONMENT/deployment-branch-policies" -f name='v*' -f type=tag >/dev/null

# Sent on standard input, so the values never appear in a command line.
base64 < "$KEYSTORE" | tr -d '\n' | gh secret set ANDROID_KEYSTORE_BASE64 --env "$ENVIRONMENT"
printf '%s' "$PASS" | gh secret set ANDROID_KEYSTORE_PASSWORD --env "$ENVIRONMENT"
printf '%s' "$ALIAS" | gh secret set ANDROID_KEY_ALIAS --env "$ENVIRONMENT"

# Older copies stored for the whole repository are no longer read.
for name in ANDROID_KEYSTORE_BASE64 ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_ALIAS; do
  gh secret delete "$name" >/dev/null 2>&1 || true
done

cat <<DONE

Done. The release workflow can now sign the app.

Keep two things somewhere safe, such as a password manager:
  1. the file $KEYSTORE
  2. the password you just typed

If you lose either, new releases can't update the installed app. You would
have to uninstall it and install again.
DONE
