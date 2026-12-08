# DocNet

DocNet helps patients discover doctors and arrange appointments through
participating diagnostic centres. The project is a monorepo with a
patient-facing website, a separately runnable API, and a PostgreSQL database.

## Project structure

```text
apps/
  api/
    src/
      app.ts, server.ts
      config/       Runtime API configuration
      db/           PostgreSQL schema, client, and demo seed
      modules/      Auth, appointments, chat, admin, doctors, partners,
                    and directory
    drizzle/        Database migrations and snapshots
  web/
    public/         Static assets
    src/
      app/          Next.js routes; (public) and (auth) are URL-neutral groups
      components/   Reusable interface components
      features/     Domain-specific interface components
      services/     API clients
      styles/       Global stylesheet
```

Route groups do not add URL segments. Existing paths, including `/centres`,
`/doctors`, `/signup`, and `/profile`, remain unchanged. Other source folders
such as hooks, store, and shared types are added only when the application has
code that belongs there.

The provider directory and appointment requests are backed by PostgreSQL.
Patients choose a listed doctor, centre, date, and available time, then submit a
request that the centre partner must confirm or reject. Pending and confirmed
appointments block overlapping times; patients can review status and cancel
upcoming appointments from `/profile`. Linked patients, doctors, and centre
partners can exchange text messages in their dashboards: patient chats require
an appointment, doctor-centre chats require an active association, and
centre-patient chats require an appointment at that centre. Chat messages are
stored in PostgreSQL and delivered to connected clients through PostgreSQL
notifications. Dashboard chat badges show unread messages and update as a
conversation is opened and read. DocNet does not collect payment or send booking
notifications yet. Patient accounts support email/password and phone
verification in the local development environment. The phone-code simulator is
disabled in production and does not send SMS. Demo directory records are
illustrative and must not be presented as real or verified providers.

## Requirements

- Node.js 20.9 or later
- npm 10 or later
- PostgreSQL 15 or later

## Local development

Install dependencies from the repository root:

```bash
npm install
```

Create a local PostgreSQL database, then copy the environment examples:

```bash
createdb docnet_development
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
```

Update `DATABASE_URL` in `apps/api/.env` to match your PostgreSQL username,
password, host, and database. Set `AUTH_SECRET` to a unique random value with
at least 32 bytes. For a local environment you can generate one with
`openssl rand -base64 32`. Do not reuse the example or local development key
in production. Apply the schema migration and, when a sample directory is
useful for local development, seed clearly marked demo records:

```bash
npm run db:migrate
DOCNET_ALLOW_DEMO_DATA=true npm run db:seed:demo
```

The demo seed is blocked in production and requires explicit opt-in. It creates
illustrative records marked as demo and unverified; do not use it with real
patient or provider data. It includes a City Life Polyclinic listing transcribed
from user-provided photo notes. The listing is explicitly marked unverified;
contact details, doctor roster, qualifications, and timings must be confirmed
with the clinic before being relied on.

For local phone sign-in, `PHONE_OTP_MODE=development` returns a temporary
verification code in the API response and displays it in the website. This is
only a development simulator; it does not send text messages and production
startup rejects this mode. Real phone OTP requires integrating and configuring
an SMS delivery provider.

Start the website and API together from the repository root:

```bash
npm run dev
```

- Website and API: <http://localhost:3001>
- API health: <http://localhost:3001/api/health>
- API readiness including database: <http://localhost:3001/api/ready>

The website proxies `/api/*` requests to the API bound to `127.0.0.1:4001`.
Use the website URL for browser access; the API port is an internal local
service and is not exposed as a second website address. If port 3001 is
unavailable, stop the existing DocNet web process before starting the app.

## Directory API

The homepage previews 10 randomly selected doctors from the matching local
doctor directory in a horizontally scrollable carousel. **View all doctors**
opens the searchable, paginated directory at `/doctors`; page navigation loads
up to 50 results at a time without requiring the full database to be sent at
once.
The navigation links lead to the doctor directory, diagnostic-centre
directory, and the corresponding homepage sections.

- `GET /api/doctors?q=&specialty=&location=&limit=20&offset=0` — published
  doctors with their specialities and active diagnostic-centre partnerships.
  Set `random=true` to randomly select results for the homepage carousel.
- `GET /api/doctors/:doctorId` — one published doctor profile and its
  participating diagnostic centres.
- `GET /api/specialties` — specialities represented in the public directory.
- `GET /api/locations` — areas with public doctor listings.
- `GET /api/diagnostic-centres?limit=20&offset=0` — paginated centres linked to
  published doctors, with doctor counts and contact details.
- `GET /api/diagnostic-centres/:centreId` — a centre profile, weekly opening
  hours, listed services, and doctors, including available timing/fee fields.

Doctor searches are database-filtered and paginated. The maximum page size is
50. Fees are stored as integer paise in PostgreSQL and returned as
`consultationFeePaise`. Centre listings and rosters are paginated where
appropriate. Unknown fees, qualifications, experience, and timings remain null
and are displayed as not provided rather than inferred.

For local development, open the site at `http://localhost:3001`. API calls use
the same origin through the website proxy, preserving the patient session
cookie without browser cross-origin requests.

## Patient accounts

- The homepage `Sign up` link opens the account creation form at `/signup`;
  successful registration takes the patient to `/profile`.
- `/profile` displays the signed-in patient's name, photo, contact details, and
  verification status. Appointment history and medical records are not
  available yet.
- `POST /api/auth/signup` — register with full name, email, and password.
- `POST /api/auth/login` — sign in with email and password.
- `POST /api/auth/phone/request` — request a phone verification code.
- `POST /api/auth/phone/verify` — verify the code and sign in or create a
  patient account.
- `GET /api/auth/me` — read the current patient session.
- `POST /api/auth/logout` — invalidate the current session.

Sessions use opaque, random tokens in `HttpOnly`, `SameSite=Lax` cookies; only
token hashes are stored in PostgreSQL. Passwords are stored as salted scrypt
hashes. Phone codes are stored as keyed HMAC hashes, expire after five minutes,
are single-use, and have attempt and resend limits. Mutating auth requests
require a configured `Origin`. Email verification and account recovery are not
implemented yet, so email accounts report `emailVerified: false`.

## Diagnostic centre partner portal

- `/partner` lets a centre request access to an existing listed centre, submit a
  new centre for review, or sign in. New centres and partner accounts are
  unpublished/pending until DocNet separately approves the centre listing and
  partner access.
- `/partner/dashboard` manages company contact details and centre photos,
  weekly centre opening hours, partner-created doctor listings with
  qualifications, speciality, consultation fees and timings, and diagnostic
  services with descriptions, prices and images.
- `/partner/dashboard/bookings` lets an approved centre partner review incoming
  appointment requests and confirm or reject them. Booking approval does not
  involve the super-admin workflow.
- Partner profile, doctor, and service changes are saved but remain unpublished
  until reviewed. Editing an active centre or a partner-created doctor hides
  that listing while it is under review. Existing demo doctor records are
  read-only in the partner portal.
- `/doctor` provides a separate doctor registration and sign-in experience;
  `/doctor/dashboard` lets doctors manage their name, speciality, qualifications,
  experience, and profile photo. Profiles require DocNet approval before
  publication. Doctors can create a profile before connecting to a centre, but
  a participating diagnostic-centre connection is required before they can
  appear in centre-based doctor discovery and bookings. Centre connection
  management for doctor accounts is not available in the portal yet.
- `/admin` is the restricted super-admin console. It provides separate queues
  for partner access, centre profile changes, doctors, and diagnostic services.
  Doctor submissions from both centre partners and standalone doctor accounts
  appear in the doctor queue. Approvals publish reviewed centre/doctor/service
  listings and update doctor account status; rejections keep them unpublished.
  Verify partner identity and submitted provider credentials before deciding.
- Admin accounts cannot be created through the website. After applying database
  migrations, create an admin in an interactive terminal from the repository
  root. The password prompt does not echo the password:

```sh
npm run db:migrate
npm run admin:create
```

Enter an admin email, display name, and a password of at least 12 characters.
Then open `http://localhost:3001/admin` and sign in. Admin sessions use a
separate, HTTP-only cookie and expire after eight hours. Keep admin credentials
private and only provision trusted operators.

Image uploads use S3-compatible storage only. JPEG, PNG, and WebP files (up to
5 MB) are written to the configured bucket in every environment; the API does
not store or serve uploaded files locally. Configure these variables in
`apps/api/.env`:

| Variable | Purpose |
| --- | --- |
| `S3_REGION` | Bucket region |
| `S3_BUCKET` | Bucket name |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | Optional local credentials; leave empty when using an AWS profile or workload role |
| `S3_PUBLIC_BASE_URL` | HTTPS CloudFront URL used to display uploaded images |
| `S3_ENDPOINT` | Optional S3-compatible endpoint, such as R2 or MinIO |

### Provision a private S3 bucket and CloudFront

The Terraform configuration in `infra/aws` creates a private, encrypted S3
bucket, a CloudFront distribution using Origin Access Control, and an EC2 IAM
role with write access only to DocNet's patient, doctor, and centre image
prefixes. The distribution uses the Asia-Pacific edge locations for the initial
India market. It does not create access keys or store AWS credentials.

Authenticate to the intended AWS account with an AWS CLI profile or workload
role that can create S3, CloudFront, and IAM resources. Review the Terraform
plan and AWS charges before applying. Terraform 1.5+ is required:

```sh
AWS_PROFILE=docnet-admin terraform -chdir=infra/aws init
AWS_PROFILE=docnet-admin terraform -chdir=infra/aws plan \
  -var='bucket_name=choose-a-globally-unique-bucket-name'
AWS_PROFILE=docnet-admin terraform -chdir=infra/aws apply \
  -var='bucket_name=choose-a-globally-unique-bucket-name'
```

Attach the resulting `api_instance_profile_name` to the EC2 instance running
the API. Set `S3_BUCKET`, `S3_REGION`, and `S3_PUBLIC_BASE_URL` from the
Terraform outputs. The API uses the EC2 role automatically; keep the
access-key variables empty.

CloudFront makes uploaded profile images publicly retrievable by URL while the
S3 bucket itself remains private. Upload only images intended for public
display; do not use this bucket for medical reports or private records.

If the S3 variables are empty, image upload requests return `503` until S3 is
configured; other API functionality remains available. Previously saved local
`/api/uploads/...` images are no longer served and must be uploaded to S3 again.

## Database changes

Edit `apps/api/src/db/schema.ts`, then generate and apply a migration:

```bash
npm run db:generate
npm run db:migrate
```

Do not edit an already-applied migration. Add a new migration for subsequent
schema changes.

## Checks

Run from the repository root:

```bash
npm run lint
npm run typecheck
npm run build
npm run test:auth
npm run test:booking
```

## Environment variables

| Variable | App | Purpose |
| --- | --- | --- |
| `API_HOST` | API | Listening interface; defaults to `127.0.0.1` |
| `API_PORT` | API | Internal listening port; defaults to `4001` |
| `WEB_ORIGIN` | API | Comma-separated allowed browser origins |
| `DATABASE_URL` | API and migrations | PostgreSQL connection URL |
| `AUTH_SECRET` | API | At least 32 random bytes for hashing phone OTP codes |
| `PHONE_OTP_MODE` | API | `development` simulator or `disabled`; production requires `disabled` |
| `S3_REGION`, `S3_BUCKET` | API | S3-compatible image destination |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | API | Restricted server-side image upload credentials |
| `S3_PUBLIC_BASE_URL` | API | HTTPS base URL for uploaded images |
| `S3_ENDPOINT` | API | Optional S3-compatible endpoint |
| `DOCNET_API_URL` | Web | Internal API target for the same-origin proxy |
| `NEXT_PUBLIC_GOOGLE_MAPS_EMBED_API_KEY` | Web | Google Maps Embed API key, restricted to the website's HTTP referrers and the Maps Embed API |
| `DOCNET_ALLOW_DEMO_DATA` | Demo seed only | Must be `true` to seed sample records |

The Maps key is intentionally exposed to the browser. Restrict it by HTTP
referrer and enable only the Maps Embed API. Set it in `apps/web/.env.local`;
restart the development server or rebuild the web app after changing it.

Never commit `.env` files, credentials, or real patient information.
