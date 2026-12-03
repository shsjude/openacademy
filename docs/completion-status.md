# Verified deployment checkpoint

3 December 2026: https://skoolharbor.com and https://api.skoolharbor.com are deployed to the existing dedicated AWS resources. HTTPS, database TLS, private S3 documents, native Cognito password login/callback/logout, all five restricted public personas and authenticated header switching are verified.

122 live API probes, eight cross-portal workflow groups and nine public authorization/isolation checks pass. Browser acceptance verifies homepage desktop/mobile, functional internal links, direct Google authorization parameters, five same-session portal switches and logout. All five portal captures show meaningful fictional data and no mobile page overflow. Genuine images are in client/public/product and docs/screenshots/ninja-*.

Thirty-seven applicable application tables have live demonstration records, including two clearly identified native TEST_FIXTURE visitor rows, not fabricated Google activity. The original institution was renamed in place to International School of Ninja. Live counts, schema/ERD and deployment maintenance are documented separately.

Remaining acceptance gate: one real interactive Google login to verify federation callback, first-time JIT provisioning and public audience eligibility end to end. Repeat Google login must then reuse the same identity. The Google Console External/Production setting is not available through downloaded client credentials; verify it manually if login is blocked. No extra account credentials or approvals are required to explore once this gate passes.

Legacy dependency advisories and the unperformed backup restoration drill remain documented limitations. Release source is prepared on a branch based on the already-cleaned remote history; main is not merged or rewritten. Private access instructions are only in the ignored credentials directory. Approved budget remains USD 60/month, estimated USD 40–58 at low traffic; no duplicate infrastructure was created.
