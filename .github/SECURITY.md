# Security policy

## Reporting a problem

Report it privately: open the repository's **Security** tab and choose
**Report a vulnerability**
(<https://github.com/JaceProgramming/sparq/security/advisories/new>). Please do
not open a public issue or pull request for it.

Say what you did, what happened, and what you expected. Do not include a real
API key or a real person's session in the report; a made-up example is enough.

Fixes are made on `main`. There are no maintained release branches.

## What counts

Sparq runs on the user's own computer with the user's own Gemini API key, so
the things worth reporting are the ones that would expose that key, spend it,
or expose what a learner said:

- A way for the key, or the short-lived voice credential, to reach the browser,
  a log, a file or another site.
- A way for a page on another site to make the live server
  (`npm run web:live`) call the model.
- A way around the request limit of the live routes.
- The static build (`npm run build:cloudflare`) shipping a model route, a
  credential, a development screen or a saved round.
- A stored round being readable from outside the browser profile it was saved
  in.

## What does not

- Running the live server on another hostname, behind a tunnel or a reverse
  proxy, or deployed. It has no login and `README.md` says not to do that.
- Someone with access to your browser profile reading your rounds. They are
  kept as plain text in local storage, as `README.md` says.
- What Google does with the requests your key sends. See the Gemini API terms
  for your tier.

## If you committed a key

Revoke the key first, at <https://aistudio.google.com/apikey>, then remove it.
A key that reached a public repository is compromised even after the commit is
deleted.
