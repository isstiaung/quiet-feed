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
  for the `storage` permission alone.
- It makes no network requests of its own and collects nothing.
- It doesn't read form fields, cookies or tokens. In the app you log in on
  the site's own page inside a web view.

A change that widens any of these is a security change and will be called
out in the release notes.

## Supported versions

Only the latest release gets fixes.
