# Security

Quiet Feed runs on pages where you are signed in, so a flaw here matters.

## Reporting a problem

Please don't open a public issue for a security problem. Use GitHub's
private report instead: on this repository, open **Security**, then
**Report a vulnerability**. Say what you found, how to reproduce it, and
which version you were on (the popup's "Copy diagnostics" output has it).

This is a personal project with no fixed response time. Reports are read,
and a fix is released as a new version when one is needed.

## What Quiet Feed has access to

- The extension runs only on instagram.com, x.com and twitter.com, and asks
  for two permissions: `storage` and `activeTab`. The only other extension
  that may message it is Rot Report's; no web page may.
- The extension makes no network requests of its own and collects nothing.
- Neither reads form fields, cookies or tokens. In the app you log in on
  the site's own page inside a web view.
- The Android app collects nothing and contacts no server unless you switch
  on reporting and pair it with your own Rot Report server (README,
  "Privacy"). Then it sends what you see on the two sites to that one https
  address. Things worth reporting here in particular: any way a page could
  get the token, any way records could go to another address, any way a
  message or login page could be read, and any way an unsigned site
  definition could be accepted.

A change that widens any of these is a security change and will be called
out in the release notes.

## Supported versions

Only the latest release gets fixes.
