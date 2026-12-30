# Security

If you find a way for Quiet Feed to harm the people who use it, please report
it privately: on GitHub, open the repository's **Security** tab and choose
**Report a vulnerability**. Please do not open a public issue for it.

Things that matter most here:

- a list rule that hides something people need to see (a warning, a consent
  prompt, a message), or that could be used to hide it;
- anything that would let a list do more than hide (run a script, block or
  redirect a request);
- anything in the helper that reads a page, sends data anywhere, or acts on
  a site other than Instagram and X.

People's browsers read the lists from the `live` branch. Only a release
moves it, after the tests pass, and a change then reaches the people who
added a list the next time their browser looks for a new copy (Brave looks
every 24 hours). Changes reach `main` through a pull request and the tests.
