# Security Policy

## Supported versions

| Version | Supported |
| --- | --- |
| 1.0.x   | Yes |

## Reporting a vulnerability

Please **do not** open a public issue for security problems.

Report vulnerabilities privately with GitHub's **private vulnerability reporting**:

1. Open the **Security** tab of this repository.
2. Click **Report a vulnerability**.
3. Describe the problem, the affected version and browser, and steps to reproduce it.

If private vulnerability reporting is not available on this repository, open a public issue that only asks the
maintainer (Zix | T2 Development) for a private contact channel, without including any vulnerability details.

Please include:

- The T2 Shield version and the browser and version you tested.
- A description of the issue and its impact.
- Steps to reproduce, or a minimal proof of concept.

You can expect an acknowledgement from the maintainer. Please give the maintainer reasonable time to investigate
and release a fix before disclosing the issue publicly.

## Scope

T2 Shield is designed to make no network requests of its own except Twitch's own playlist/token requests on twitch.tv
(Twitch module), to run no remote code, and to store settings only in
local extension storage. Examples of in-scope issues:

- A web page or another extension being able to change T2 Shield's settings or allowlist.
- Script injection in the popup or settings page.
- The extension sending data anywhere.

Ads that are not blocked, or websites broken by filtering, are filter issues rather than security issues;
please use the filter issue template for those.
