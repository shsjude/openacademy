# Security reporting

Do not post credentials, real school data, authentication tokens, signed document URLs or exploit details in a public issue. Use GitHub's private vulnerability-reporting option when enabled. If no private reporting route is offered, open a minimal issue asking the maintainer for a private contact channel without including vulnerability details.

The public demonstration contains fictional records and restricts public visitors to read-only personas. Institutional deployments must leave DEMO_AUTH_ENABLED=false unless intentionally operating a synthetic public demonstration. Google identities must be bound by verified issuer and subject, never privileged email matching.

Use verified PostgreSQL TLS, a non-owner runtime database login without BYPASSRLS, scoped workload IAM roles, private S3, explicit CORS origins, backups and bounded logging. Store Google OAuth secrets outside the runtime parameter prefix. AWS Budgets are alerts, not a hard spending cap.
