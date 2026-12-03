# Live refinement checkpoint — 4 December 2026

Frontend: https://skoolharbor.com ; API: https://api.skoolharbor.com . Existing dedicated AWS resources are reused; no infrastructure was provisioned or changed and the approved USD 60 monthly budget is retained.

The homepage presents the MIT-licensed SIS/LMS, with four public portal previews and genuine application screenshots. The redundant one-account/five-portals copy and AWS-specific marketing have been removed. Institutional ownership and supported self-hosted deployment are described in vendor-neutral language; technical documentation continues to identify the current AWS dependencies.

Public personas are School Administrator, Teacher, Student and Parent / Guardian. Super Administrator is rejected by the server for public identities, including prior administrator-persona cookies. Privately authorized platform administration retains its original API and dashboard, with no demo switcher. Institutional deployments retain distinct accounts, assigned roles and demo features disabled by default.

Six backend tests and the frontend test pass. Eight deployed public access/privacy/isolation checks and eight private cross-portal workflow groups pass after deployment. Private Super Administrator API/dashboard verification passes. See final-browser-results.json for the current four-portal browser acceptance result and screenshots/homepage-* for desktop/mobile captures.

Google direct authorization, PKCE, state and nonce are preserved. The live database confirms one real Google visitor with a unique stable identifier, restricted DEMO role and Ninja school association. Native QA fixtures are counted separately. Google Console External/Production audience publishing status cannot be independently established using the OAuth client secret. JIT uniqueness and prevention of privileged email linking pass the database-backed regression test. The shared public data remains protected against mutation; original authorized private workflows remain functional.

Reviewed source updates remain on deployment/skoolharbor-public-demo. Main and the already-cleaned remote history are not merged or rewritten. Private access instructions remain only in credentials/private-access.md. Existing dependency advisories and the unperformed backup restore drill remain documented limitations.
