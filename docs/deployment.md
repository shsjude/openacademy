# Live deployment and maintenance

Updated 3 December 2026. Existing resources were reused; no SilverLens application infrastructure was modified. Dedicated deployment identity verified in account 460047018384, us-east-1, using the silverlens CLI profile.

## Endpoints and architecture

- Frontend: https://skoolharbor.com ; https://www.skoolharbor.com redirects to apex. Amplify app d2s1gy950w7hjc, demo branch. HTTPS managed by Amplify.
- API: https://api.skoolharbor.com ; EC2 i-045ca9e1129ce97b8, t3.small Standard CPU credit mode, Docker/systemd restart always. Caddy renews HTTPS automatically.
- Dedicated RDS PostgreSQL 16 db.t4g.micro, Single-AZ, 20 GB gp3, private. Security group permits PostgreSQL only from the dedicated backend security group. Application login has DML permissions, no superuser, BYPASSRLS or table ownership. Migrations use the deployment identity through scoped SSM forwarding; runtime owner-secret access stays disabled.
- Cognito pool us-east-1_mWPEZPfJ5, public client 6omqbr26isgmkr8u2seeasdusl. Existing Google provider/domain/client reused. Secrets remain deployment-only.
- Private S3 skoolharbor-demo-460047018384-us-east-1; signed authorized downloads, TLS-only, versioning and old-version lifecycle.
- Existing Route 53 zone Z06881581YRTG4ALWAR6T. Registrar delegation verified before production records. No duplicate zone, NAT gateway or load balancer.

## Cost controls

Approved budget: USD 60/month, incremental SkoolHarbor only. Planning range USD 40–58/month at low traffic, excluding tax/domain renewal. EC2 about USD 15.18; RDS compute about USD 11.68; RDS storage about USD 2.30; EC2 EBS about USD 0.64; public IPv4 about USD 3.65. Allow remaining USD 6–24 for Amplify builds/hosting, DNS queries, S3/requests, Cognito usage, monitoring, logs and transfer. Usage-based services can exceed estimates; alerts are not a hard spending cap.

Project=SkoolHarbor cost allocation tag activated. Project budget alerts at actual 50/80/100% and forecast 100%. CPU credit, RDS storage and surplus-credit alarms, seven-day CloudWatch log retention and log-volume alarm configured. EC2 Standard mode prevents unlimited CPU surplus billing; RDS burst credits still require monitoring. No RDS storage autoscaling.

## Maintenance

Use scripts/aws-role.sh with the dedicated assumed deployment role and profile silverlens. Never run the API with database-owner credentials. Infrastructure source is in infra/; keep private Terraform variables/state outside Git. Confirm Project tags before remote commands. The remote helper refuses a target without the SkoolHarbor tag.

Backend: package server only, excluding node_modules, .env and macOS metadata; upload to the dedicated deployment prefix; build the existing Docker image and restart skoolharbor-api through SSM. Check systemctl is-enabled/is-active and the HTTPS health endpoint. Frontend: build client with public API/Cognito values, then scripts/deploy-amplify.py uploads the build to the existing app. No secrets belong in the bundle.

Database: apply missing versioned migrations through a deployment-owned SSM tunnel with verified RDS TLS. Do not enable owner-secret access on the backend. Seed only a new fictional deployment; preserve existing synthetic records. Migration 006 renames the original school, without recreating it. DB and ERD: schema.md; actual counts: live-database-counts.json.

Native credentials are stored only in ignored credentials/demo-accounts.json (private permissions). Sign in at /login using the separate email/password option. Do not publish these credentials. Public visitors use Google, then /demo to select a server-authorized read-only persona. See google-authentication.md.

## Verification and remaining limits

Live API, cross-portal persistence, public access-control and browser results are stored beside this document. Portal screenshots are actual deployed synthetic screens. A successful health check alone is not acceptance.

Final real interactive Google authentication and Google Console External/Production publishing verification require an account holder. No Google activity is fabricated by native QA fixtures. Legacy dependency advisories remain in audit reports. Backup configuration exists; a restore drill has not been performed. Unreviewed changes are never merged into main; cleaned remote history must not be overwritten by the old local branch ancestry.
