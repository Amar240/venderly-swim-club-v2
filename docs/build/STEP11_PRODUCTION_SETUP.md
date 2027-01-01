# Step 11 — Production for Splash Manager (Graylyn first)

Written 2027-01-01. Production is separate from the sandbox and from Wedgewood.
Nothing here changes `main`, the service `swim-club-v2-dev`, or the database `swimclub`.

## Names

| Thing | Name |
|---|---|
| App Runner service | `splash-manager-prod` (us-east-2, branch `v3`, deploys by hand) |
| Database server | `splash-manager-prod` (its own RDS instance: Postgres 16.13, db.t4g.micro, 20 GB, encrypted, private, 14 days of backups, deletion protection) |
| Database | `splash_prod`, created with the server |
| Secrets | Parameter Store, SecureString, under `/splash-manager/prod/` |
| Instance role | `splash-manager-prod-instance-role` |

Production has a database server of its own. The first plan was a new database on the shared
server `swim-club-v2`, but that server accepts connections only from the apps inside AWS
(checked 2027-01-01: its firewall allows port 5433 from the App Runner connector and nothing
else), so nobody can run SQL on it from a laptop, and opening it to the internet to do so would
have meant changing the server Wedgewood runs on. A separate server needs no SQL at all and
leaves that one untouched.

The new server uses the same firewall group (`sg-0a148fb8cda3c95e1`) and the same port (5433)
as the existing one, so the App Runner connector reaches it with no network change.

## Created on 2027-01-01

- Database server `splash-manager-prod`: available, address
  `splash-manager-prod.cbc8s64guu0e.us-east-2.rds.amazonaws.com`, port 5433.
- Five secrets under `/splash-manager/prod/`.
- Role `splash-manager-prod-instance-role`: reads those five, sends sign-in email, calls Bedrock.
- Scaling rule `splash-manager-prod`: 1 to 2 instances, so the small database is never flooded
  with connections.
- Service `splash-manager-prod`:
  `arn:aws:apprunner:us-east-2:980228515132:service/splash-manager-prod/973e1c7ccca942178138cf4a5f96251f`,
  address `https://2awiebfgdy.us-east-2.awsapprunner.com`.

## Order

1. Database server and the five secrets, from a person's own terminal in one session. The
   database password is made there, used twice and never shown.
2. Instance role that may read those five, send sign-in email and call Bedrock.
3. The service, reading its secrets from Parameter Store.
4. Its own address set as `CORS_ORIGIN`, `DASHBOARD_URL` and `MEMBER_SITE_URL`; later the
   custom domain.
5. First sign-in by the bootstrap Venderly admin, then remove `PLATFORM_BOOTSTRAP_*`.
6. Graylyn created in the Venderly admin: location id, new webhook secret, GoHighLevel token.

## 1. Database server and secrets

```
DBPASS=$(openssl rand -hex 24)

aws rds create-db-instance --region us-east-2 \
  --db-instance-identifier splash-manager-prod \
  --engine postgres --engine-version 16.13 \
  --db-instance-class db.t4g.micro \
  --allocated-storage 20 --storage-type gp3 --storage-encrypted \
  --db-name splash_prod --master-username splash_admin \
  --master-user-password "$DBPASS" \
  --port 5433 \
  --vpc-security-group-ids sg-0a148fb8cda3c95e1 \
  --db-subnet-group-name default-vpc-0387a4d74b44a5a9f \
  --no-publicly-accessible \
  --backup-retention-period 14 \
  --deletion-protection --copy-tags-to-snapshot \
  --query "DBInstance.DBInstanceStatus"

aws ssm put-parameter --region us-east-2 --type SecureString --name /splash-manager/prod/DATABASE_URL --query Version --value "postgresql://splash_admin:$DBPASS@splash-manager-prod.cbc8s64guu0e.us-east-2.rds.amazonaws.com:5433/splash_prod?sslmode=require"
aws ssm put-parameter --region us-east-2 --type SecureString --name /splash-manager/prod/JWT_SECRET --query Version --value "$(openssl rand -base64 48)"
aws ssm put-parameter --region us-east-2 --type SecureString --name /splash-manager/prod/LOGIN_CODE_SECRET --query Version --value "$(openssl rand -base64 48)"
aws ssm put-parameter --region us-east-2 --type SecureString --name /splash-manager/prod/INTEGRATION_ENCRYPTION_KEY --query Version --value "$(openssl rand -base64 32)"
aws ssm put-parameter --region us-east-2 --type SecureString --name /splash-manager/prod/WEBHOOK_SECRET --query Version --value "$(openssl rand -hex 32)"
```

The app signs in as the server's own admin login for now. Give it a narrower login once there
is a safe way to run SQL on the server.

`INTEGRATION_ENCRYPTION_KEY` seals every club's GoHighLevel token and every household link.
If it is lost, all of them must be entered or sent again. Never reuse the sandbox's.

## 3. Plain settings

`APP_MODE=pilot` (the mode that hosts many clubs), `NODE_ENV=production`, `PORT=3000`,
`GHL_PAYMENT_MODE=live`, `SES_FROM_ADDRESS`, `PLATFORM_BOOTSTRAP_EMAIL`, `PLATFORM_BOOTSTRAP_NAME`,
`DISABLE_EMAIL_DIGEST=true`, `AI_MAPPING_ENABLED`, `BEDROCK_REGION`, `BEDROCK_MODEL_ID`.
The sign-out and webhook clean-up jobs stay on (no `DISABLE_` setting for them).
Size: 1 vCPU, 2 GB. Health check: `/api/v1/health`.

## Known limits on day one

- AWS email is in test mode: sign-in codes reach only verified addresses. Ask AWS for
  production access (about a day). Family emails go through GoHighLevel and are not affected.
- One database server in one zone, 14 days of backups. A second zone doubles its cost.
