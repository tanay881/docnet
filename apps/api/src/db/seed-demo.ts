import "dotenv/config";
import { and, eq, isNull } from "drizzle-orm";
import { cityLifeDoctors, cityLifeSourceNote } from "./city-life-polyclinic.js";
import { createDatabase } from "./client.js";
import {
  diagnosticCentres,
  doctorCentres,
  doctors,
  doctorSpecialties,
  locations,
  specialties,
} from "./schema.js";

if (process.env.NODE_ENV === "production") {
  throw new Error("Demo directory data cannot be seeded in production.");
}

if (process.env.DOCNET_ALLOW_DEMO_DATA !== "true") {
  throw new Error(
    "Set DOCNET_ALLOW_DEMO_DATA=true to seed illustrative directory records.",
  );
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL is required to seed demo directory data.");
}

const locationSeeds = [
  {
    name: "Shibpur",
    slug: "shibpur",
    city: "Howrah",
    district: "Howrah",
    state: "West Bengal",
    country: "IN",
  },
  {
    name: "Howrah Maidan",
    slug: "howrah-maidan",
    city: "Howrah",
    district: "Howrah",
    state: "West Bengal",
    country: "IN",
  },
  {
    name: "Bally",
    slug: "bally",
    city: "Howrah",
    district: "Howrah",
    state: "West Bengal",
    country: "IN",
  },
  {
    name: "Ichapur",
    slug: "ichapur",
    city: "Howrah",
    district: "Howrah",
    state: "West Bengal",
    country: "IN",
  },
];

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

const specialtyNames = [
  "Cardiologist",
  "Orthopaedic",
  "Paediatrician",
  ...cityLifeDoctors.map((doctor) => doctor.specialty),
];
const specialtySeeds = [
  ...new Map(
    specialtyNames.map((name) => [slugify(name), { name, slug: slugify(name) }]),
  ).values(),
];

const centreSeeds: Array<{
  name: string;
  slug: string;
  address: string;
  locationSlug: string;
  phoneNumbers?: string[];
  sourceNote?: string;
}> = [
  {
    name: "Lifeline Diagnostic Centre",
    slug: "lifeline-diagnostic-centre",
    address: "12 G.T. Road, Shibpur, Howrah",
    locationSlug: "shibpur",
  },
  {
    name: "Howrah Health Point",
    slug: "howrah-health-point",
    address: "28 Dobson Road, Howrah Maidan",
    locationSlug: "howrah-maidan",
  },
  {
    name: "Shibpur Diagnostic Hub",
    slug: "shibpur-diagnostic-hub",
    address: "44 Andul Road, Shibpur, Howrah",
    locationSlug: "shibpur",
  },
  {
    name: "Swasthya Diagnostic Centre",
    slug: "swasthya-diagnostic-centre",
    address: "7 Nischinda Road, Bally, Howrah",
    locationSlug: "bally",
  },
  {
    name: "City Life Polyclinic",
    slug: "city-life-polyclinic",
    address: "118/1 MB Road, Notun Rasta crossing, Bantra, Ichapur, West Bengal 711104",
    locationSlug: "ichapur",
    phoneNumbers: ["9674757021", "9674757022"],
    sourceNote: cityLifeSourceNote,
  },
];

const doctorSeeds = [
  {
    name: "Dr. Ananya Sen",
    qualification: "MBBS, MD, DM Cardiology",
    experienceYears: 12,
    imageUrl:
      "https://images.unsplash.com/photo-1559839734-2b71ea197ec2?auto=format&fit=crop&w=240&h=240&q=80",
    specialtySlug: "cardiologist",
    centres: [
      { centreSlug: "lifeline-diagnostic-centre", feePaise: 80000 },
      { centreSlug: "howrah-health-point", feePaise: 80000 },
    ],
  },
  {
    name: "Dr. Arjun Mukherjee",
    qualification: "MBBS, MS Orthopaedics",
    experienceYears: 9,
    imageUrl:
      "https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?auto=format&fit=crop&w=240&h=240&q=80",
    specialtySlug: "orthopaedic",
    centres: [
      { centreSlug: "shibpur-diagnostic-hub", feePaise: 60000 },
      { centreSlug: "lifeline-diagnostic-centre", feePaise: 60000 },
    ],
  },
  {
    name: "Dr. Priya Chatterjee",
    qualification: "MBBS, MD Paediatrics",
    experienceYears: 11,
    imageUrl:
      "https://images.unsplash.com/photo-1594824476967-48c8b964273f?auto=format&fit=crop&w=240&h=240&q=80",
    specialtySlug: "paediatrician",
    centres: [
      { centreSlug: "howrah-health-point", feePaise: 50000 },
      { centreSlug: "swasthya-diagnostic-centre", feePaise: 50000 },
    ],
  },
];

const { db, pool } = createDatabase(databaseUrl);

try {
  await db.transaction(async (tx) => {
    for (const location of locationSeeds) {
      await tx
        .insert(locations)
        .values(location)
        .onConflictDoUpdate({
          target: locations.slug,
          set: { name: location.name, city: location.city },
        });
    }

    for (const specialty of specialtySeeds) {
      await tx
        .insert(specialties)
        .values(specialty)
        .onConflictDoUpdate({
          target: specialties.slug,
          set: { name: specialty.name },
        });
    }

    const locationRows = await tx.select().from(locations);
    const specialtyRows = await tx.select().from(specialties);
    const locationsBySlug = new Map(
      locationRows.map((location) => [location.slug, location.id]),
    );
    const specialtiesBySlug = new Map(
      specialtyRows.map((specialty) => [specialty.slug, specialty.id]),
    );

    for (const centre of centreSeeds) {
      const locationId = locationsBySlug.get(centre.locationSlug);
      if (!locationId) {
        throw new Error(`Missing demo location: ${centre.locationSlug}`);
      }

      await tx
        .insert(diagnosticCentres)
        .values({
          name: centre.name,
          slug: centre.slug,
          address: centre.address,
          phoneNumbers: centre.phoneNumbers ?? [],
          sourceNote: centre.sourceNote ?? null,
          locationId,
          isActive: true,
          isDemo: true,
        })
        .onConflictDoUpdate({
          target: diagnosticCentres.slug,
          set: {
            name: centre.name,
            address: centre.address,
            phoneNumbers: centre.phoneNumbers ?? [],
            sourceNote: centre.sourceNote ?? null,
            locationId,
            isActive: true,
            isDemo: true,
          },
        });
    }

    const centreRows = await tx.select().from(diagnosticCentres);
    const centresBySlug = new Map(
      centreRows.map((centre) => [centre.slug, centre.id]),
    );

    for (const doctor of doctorSeeds) {
      const specialtyId = specialtiesBySlug.get(doctor.specialtySlug);
      if (!specialtyId) {
        throw new Error(`Missing demo specialty: ${doctor.specialtySlug}`);
      }

      const [existingDoctor] = await tx
        .select({ id: doctors.id })
        .from(doctors)
        .where(
          and(
            eq(doctors.name, doctor.name),
            eq(doctors.qualification, doctor.qualification),
            eq(doctors.isDemo, true),
          ),
        )
        .limit(1);
      const doctorId =
        existingDoctor?.id ??
        (
          await tx
            .insert(doctors)
            .values({
              name: doctor.name,
              qualification: doctor.qualification,
              experienceYears: doctor.experienceYears,
              imageUrl: doctor.imageUrl,
              isPublished: true,
              isVerified: false,
              isDemo: true,
            })
            .returning({ id: doctors.id })
        )[0]?.id;
      if (!doctorId) {
        throw new Error(`Could not create demo doctor: ${doctor.name}`);
      }

      await tx
        .update(doctors)
        .set({
          qualification: doctor.qualification,
          experienceYears: doctor.experienceYears,
          imageUrl: doctor.imageUrl,
          isPublished: true,
          isVerified: false,
          isDemo: true,
        })
        .where(eq(doctors.id, doctorId));

      await tx
        .insert(doctorSpecialties)
        .values({ doctorId, specialtyId })
        .onConflictDoNothing();

      for (const link of doctor.centres) {
        const centreId = centresBySlug.get(link.centreSlug);
        if (!centreId) {
          throw new Error(`Missing demo diagnostic centre: ${link.centreSlug}`);
        }

        await tx
          .insert(doctorCentres)
          .values({
            doctorId,
            centreId,
            consultationFeePaise: link.feePaise,
            isActive: true,
          })
          .onConflictDoUpdate({
            target: [doctorCentres.doctorId, doctorCentres.centreId],
            set: {
              consultationFeePaise: link.feePaise,
              isActive: true,
            },
          });
      }
    }

    const cityLifeCentreId = centresBySlug.get("city-life-polyclinic");
    if (!cityLifeCentreId) {
      throw new Error("Missing demo diagnostic centre: city-life-polyclinic");
    }

    for (const listedDoctor of cityLifeDoctors) {
      const specialtySlug = slugify(listedDoctor.specialty);
      const specialtyId = specialtiesBySlug.get(specialtySlug);
      if (!specialtyId) {
        throw new Error(`Missing demo specialty: ${listedDoctor.specialty}`);
      }

      const qualification =
        listedDoctor.qualifications.length > 0
          ? listedDoctor.qualifications.join(", ")
          : null;
      const [existingDoctor] = await tx
        .select({ id: doctors.id })
        .from(doctors)
        .where(
          and(
            eq(doctors.name, listedDoctor.name),
            eq(doctors.isDemo, true),
            qualification === null
              ? isNull(doctors.qualification)
              : eq(doctors.qualification, qualification),
          ),
        )
        .limit(1);
      const doctorId =
        existingDoctor?.id ??
        (
          await tx
            .insert(doctors)
            .values({
              name: listedDoctor.name,
              qualification,
              experienceYears: null,
              imageUrl: null,
              isPublished: true,
              isVerified: false,
              isDemo: true,
            })
            .returning({ id: doctors.id })
        )[0]?.id;
      if (!doctorId) {
        throw new Error(`Could not create listed doctor: ${listedDoctor.name}`);
      }

      await tx
        .update(doctors)
        .set({
          qualification,
          experienceYears: null,
          imageUrl: null,
          isPublished: true,
          isVerified: false,
          isDemo: true,
        })
        .where(eq(doctors.id, doctorId));

      await tx
        .insert(doctorSpecialties)
        .values({ doctorId, specialtyId })
        .onConflictDoNothing();

      await tx
        .insert(doctorCentres)
        .values({
          doctorId,
          centreId: cityLifeCentreId,
          consultationFeePaise: null,
          timings: listedDoctor.timings,
          isActive: true,
        })
        .onConflictDoUpdate({
          target: [doctorCentres.doctorId, doctorCentres.centreId],
          set: {
            consultationFeePaise: null,
            timings: listedDoctor.timings,
            isActive: true,
          },
        });
    }
  });

  console.info(
    "Demo directory data seeded. These listings, including the City Life Polyclinic transcription, are unverified samples.",
  );
} finally {
  await pool.end();
}
