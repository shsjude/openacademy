# SkoolHarbor

SkoolHarbor is a student information and learning management platform for K–12 schools, distributed under the [MIT License](LICENSE). It brings school administration, teaching, learning and family engagement together, with a focus on affordable technology and institutional data ownership in Nigeria and across Africa.

Originally piloted across 15 schools in Nigeria at no cost to participating institutions, SkoolHarbor supports institution-controlled deployments. The public website is a fictional demonstration, not a centralized service for real institutional records.

[Live demonstration](https://skoolharbor.com) · [API](https://api.skoolharbor.com/health) · [Product presentation](https://www.linkedin.com/feed/update/urn:li:activity:7417160679092178944) · [Deployment record](docs/deployment.md)

## Demonstration

International School of Ninja contains interconnected synthetic classes, teachers, students and guardians. Google sign-in leads to four server-authorized demonstration personas: School Administrator, Teacher, Student and Parent / Guardian. The shared public demonstration is read-only. Native private accounts retain authorized editing workflows.

Google provider configuration and direct Google redirection are deployed. The live database confirms a real Google identity was automatically provisioned with restricted demonstration access. Google Console audience/publishing status still requires maintainer confirmation; see [authentication verification](docs/google-authentication.md). Private credentials are never published. Release candidates remain on a deployment branch; main-branch integration requires review.

## Architecture

React 19, Material UI, React Router and Cognito authorization code flow with PKCE; Node.js 22 and Express 5; PostgreSQL 16; private S3 file storage. The supported production deployment uses AWS Amplify Hosting, EC2 with Docker/systemd and Caddy, private Single-AZ RDS PostgreSQL, Cognito, S3, Route 53 and CloudWatch. No NAT gateway or load balancer is required. [Infrastructure code](infra/) and [schema / ERD](docs/schema.md).

## Installation

Install Node.js 22, npm, PostgreSQL 16 and AWS CLI v2. Native PDF/chart dependencies may require Cairo, Pango, JPEG, GIF and SVG development libraries, Python and a C++ compiler; the [Dockerfile](server/Dockerfile) includes the Linux runtime dependencies.

```sh
git clone --branch deployment/skoolharbor-public-demo https://github.com/shsjude/openacademy.git
cd openacademy
cd server
npm ci
cp .env.example .env
# Configure your own database, Cognito pool/client and private S3 bucket.
npm run db:migrate
npm start
```

Create the dedicated PostgreSQL database first. Migrations require a separate deployment-owner login. The API must use a restricted DML login with no table ownership, superuser access or BYPASSRLS. Production requires verified TLS and the AWS RDS CA bundle via DB_SSL_CA_PATH; DB_SSL=false is supported for local development only. See [environment template](server/.env.example).

```sh
cd ../client
npm ci
cp .env.example .env
# Set your API and Cognito public configuration.
npm start
# Production:
npm run build
```

React environment variables are public build-time values: never include secrets. [Frontend template](client/.env.example). The documented AWS production deployment is supported; other institutional infrastructure has not been deployment-tested.

## Database and synthetic fixtures

[Versioned migrations](server/db/migrations/) reconstruct the missing schema from application SQL; they are not claimed identical to the former database. The runner uses checksums, a database lock and transactional migrations. Existing installations apply only missing migrations.

For a new, explicitly fictional demonstration database:

```sh
cd server
ALLOW_SYNTHETIC_SEED=true npm run db:seed
```

The historical filename `001_naiba.sql` is retained for migration compatibility. Migration 006 updates the existing fictional school to International School of Ninja without changing its identity. Deterministic, conflict-safe fixtures populate the 35 domain tables. Two additional authentication tables support public identities and expiring demo sessions. Never regenerate or reseed an operational database to change display names. [Live record counts](docs/live-database-counts.json).

`scripts/generate-demo.py` and `scripts/generate-documents.mjs` generate synthetic fixtures and documents for independent new deployments. Cognito account creation suppresses invitations; `server/db/link-demo-accounts.js` binds actual Cognito subjects. Keep generated account files private.

## Authentication and deployment

[Google/Cognito configuration](docs/google-authentication.md) · [Deployment and maintenance](docs/deployment.md)

Use your own Cognito pool, public app client and callback/logout URLs. Add the Cognito `/oauth2/idpresponse` URL to a Google OAuth web client, configure openid/email/profile, and store its secret only in deployment-controlled secret storage. Google Auth Platform must allow the intended audience. Do not link Google identities to privileged users by matching emails.

Public demonstration features default to **disabled** in both environment templates. Enable them only for a dedicated fictional deployment. The demo persona map must refer to that deployment's synthetic records. Authentication identifiers use database uniqueness constraints; expiring HttpOnly cookies select server-validated personas. Original portal authorization remains active and shared public mutations are rejected.

Deploy infrastructure from `infra/` with separate SkoolHarbor resources and Project tags. Review a Terraform plan and cost budget before applying. Configure API TLS, systemd restart, private RDS access only from the API security group, private S3, log retention and cost alerts. The supplied deployment wrapper is specific to this demonstration; adapt its private profile configuration for an independent account. Do not commit state, plans, `.env`, credentials, tokens or signed download links.

## Validation and limitations

```sh
npm test --prefix server
CI=true npm test --prefix client -- --watchAll=false --runInBand
node scripts/check-queries.mjs
python3 scripts/scan-secrets.py
```

Live regression scripts require privately configured synthetic QA accounts. [API results](docs/deployed-api-probes.json), [cross-portal persistence tests](docs/deployed-workflow-results.json), [public authorization tests](docs/public-demo-tests.json), [browser acceptance](docs/final-browser-results.json) and [genuine portal screenshots](docs/screenshots/).

Public editing is intentionally restricted; native private accounts support authorized create/update/delete workflows. Legacy PDF libraries and the Create React App toolchain have remaining dependency advisories recorded in the dependency audit reports. A heuristic secret scan cannot prove absence of all secrets. Automated tests do not substitute for a real Google account login or Google Console publishing verification. SMTP is opt-in and no unsolicited invitations are sent. Backups are configured; a full restoration drill remains outstanding.

## Contributing and security

Read [CONTRIBUTING](CONTRIBUTING.md), [SECURITY](SECURITY.md) and the [ownership/dependency review](docs/release/ownership-and-licenses.md). Open issues with synthetic examples only. Preserve third-party notices. Do not include credentials or private institutional data in reports. No remote history rewrite or unreviewed main-branch publication is part of this release.

Public demonstration access excludes Super Administrator, including previously issued administrator-persona cookies. Platform administration remains available only to privately authorized native accounts. Institutional deployments keep distinct accounts and assigned role permissions.
