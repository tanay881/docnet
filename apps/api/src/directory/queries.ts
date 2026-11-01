import {
  and,
  asc,
  count,
  countDistinct,
  eq,
  exists,
  ilike,
  inArray,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { createDatabase } from "../db/client.js";
import {
  diagnosticCentres,
  doctorCentres,
  doctors,
  doctorSpecialties,
  locations,
  specialties,
} from "../db/schema.js";

type Database = ReturnType<typeof createDatabase>["db"];

export type DoctorSearch = {
  doctorId?: string;
  centreId?: string;
  q?: string;
  specialty?: string;
  location?: string;
  random?: boolean;
  limit: number;
  offset: number;
};

export type PublicDoctor = {
  id: string;
  name: string;
  qualification: string | null;
  experienceYears: number | null;
  imageUrl: string | null;
  isVerified: boolean;
  isDemo: boolean;
  specialties: Array<{ id: string; name: string; slug: string }>;
  centres: PublicDoctorCentre[];
};

export type PublicDoctorCentre = {
  id: string;
  name: string;
  address: string;
  location: {
    id: string;
    name: string;
    slug: string;
    city: string;
    district: string;
    state: string;
  };
  consultationFeePaise: number | null;
  timings: string | null;
};

export type PublicDiagnosticCentre = {
  id: string;
  name: string;
  address: string;
  phoneNumbers: string[];
  sourceNote: string | null;
  isDemo: boolean;
  doctorCount: number;
  location: {
    id: string;
    name: string;
    slug: string;
    city: string;
    district: string;
    state: string;
  };
};

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

function visibleProviderFilter(): SQL {
  return sql`(${doctors.isDemo} = true or ${doctors.isVerified} = true)`;
}

function participationExists(db: Database) {
  return exists(
    db
      .select({ value: sql`1` })
      .from(doctorCentres)
      .innerJoin(
        diagnosticCentres,
        eq(doctorCentres.centreId, diagnosticCentres.id),
      )
      .where(
        and(
          eq(doctorCentres.doctorId, doctors.id),
          eq(doctorCentres.isActive, true),
          eq(diagnosticCentres.isActive, true),
        ),
      ),
  );
}

function buildDoctorFilters(
  db: Database,
  search: DoctorSearch,
): SQL | undefined {
  const filters: SQL[] = [
    eq(doctors.isPublished, true),
    visibleProviderFilter(),
    exists(
      db
        .select({ value: sql`1` })
        .from(doctorCentres)
        .innerJoin(
          diagnosticCentres,
          eq(doctorCentres.centreId, diagnosticCentres.id),
        )
        .where(
          and(
            eq(doctorCentres.doctorId, doctors.id),
            eq(doctorCentres.isActive, true),
            eq(diagnosticCentres.isActive, true),
          ),
        ),
    ),
  ];

  if (search.doctorId) {
    filters.push(eq(doctors.id, search.doctorId));
  }

  if (search.centreId) {
    filters.push(
      exists(
        db
          .select({ value: sql`1` })
          .from(doctorCentres)
          .innerJoin(
            diagnosticCentres,
            eq(doctorCentres.centreId, diagnosticCentres.id),
          )
          .where(
            and(
              eq(doctorCentres.doctorId, doctors.id),
              eq(doctorCentres.centreId, search.centreId),
              eq(doctorCentres.isActive, true),
              eq(diagnosticCentres.isActive, true),
            ),
          ),
      ),
    );
  }

  if (search.specialty) {
    filters.push(
      exists(
        db
          .select({ value: sql`1` })
          .from(doctorSpecialties)
          .innerJoin(
            specialties,
            eq(doctorSpecialties.specialtyId, specialties.id),
          )
          .where(
            and(
              eq(doctorSpecialties.doctorId, doctors.id),
              eq(specialties.slug, search.specialty),
            ),
          ),
      ),
    );
  }

  if (search.location) {
    filters.push(
      exists(
        db
          .select({ value: sql`1` })
          .from(doctorCentres)
          .innerJoin(
            diagnosticCentres,
            eq(doctorCentres.centreId, diagnosticCentres.id),
          )
          .innerJoin(
            locations,
            eq(diagnosticCentres.locationId, locations.id),
          )
          .where(
            and(
              eq(doctorCentres.doctorId, doctors.id),
              eq(doctorCentres.isActive, true),
              eq(diagnosticCentres.isActive, true),
              eq(locations.slug, search.location),
            ),
          ),
      ),
    );
  }

  if (search.q) {
    const pattern = `%${escapeLike(search.q)}%`;
    filters.push(
      or(
        ilike(doctors.name, pattern),
        ilike(doctors.qualification, pattern),
        exists(
          db
            .select({ value: sql`1` })
            .from(doctorSpecialties)
            .innerJoin(
              specialties,
              eq(doctorSpecialties.specialtyId, specialties.id),
            )
            .where(
              and(
                eq(doctorSpecialties.doctorId, doctors.id),
                ilike(specialties.name, pattern),
              ),
            ),
        ),
        exists(
          db
            .select({ value: sql`1` })
            .from(doctorCentres)
            .innerJoin(
              diagnosticCentres,
              eq(doctorCentres.centreId, diagnosticCentres.id),
            )
            .innerJoin(
              locations,
              eq(diagnosticCentres.locationId, locations.id),
            )
            .where(
              and(
                eq(doctorCentres.doctorId, doctors.id),
                eq(doctorCentres.isActive, true),
                eq(diagnosticCentres.isActive, true),
                or(
                  ilike(diagnosticCentres.name, pattern),
                  ilike(locations.name, pattern),
                  ilike(locations.city, pattern),
                ),
              ),
            ),
        ),
      )!,
    );
  }

  return and(...filters);
}

export async function searchDoctors(db: Database, search: DoctorSearch) {
  const filters = buildDoctorFilters(db, search);
  const [doctorRows, countRows] = await Promise.all([
    db
      .select({
        id: doctors.id,
        name: doctors.name,
        qualification: doctors.qualification,
        experienceYears: doctors.experienceYears,
        imageUrl: doctors.imageUrl,
        isVerified: doctors.isVerified,
        isDemo: doctors.isDemo,
      })
      .from(doctors)
      .where(filters)
      .orderBy(
        ...(search.random
          ? [sql`random()`]
          : [asc(doctors.name), asc(doctors.id)]),
      )
      .limit(search.limit)
      .offset(search.offset),
    db.select({ total: count() }).from(doctors).where(filters),
  ]);
  const countRow = countRows[0];
  if (!countRow) {
    throw new Error("Doctor directory count query returned no result.");
  }
  const { total } = countRow;

  if (doctorRows.length === 0) {
    return {
      data: [] as PublicDoctor[],
      pagination: { limit: search.limit, offset: search.offset, total },
    };
  }

  const doctorIds = doctorRows.map((doctor) => doctor.id);
  const associationRows = await db
    .select({
      doctorId: doctorSpecialties.doctorId,
      specialtyId: specialties.id,
      specialtyName: specialties.name,
      specialtySlug: specialties.slug,
      centreId: diagnosticCentres.id,
      centreName: diagnosticCentres.name,
      centreAddress: diagnosticCentres.address,
      centreTimings: doctorCentres.timings,
      locationId: locations.id,
      locationName: locations.name,
      locationSlug: locations.slug,
      city: locations.city,
      district: locations.district,
      state: locations.state,
      consultationFeePaise: doctorCentres.consultationFeePaise,
    })
    .from(doctorSpecialties)
    .innerJoin(doctors, eq(doctorSpecialties.doctorId, doctors.id))
    .innerJoin(
      specialties,
      eq(doctorSpecialties.specialtyId, specialties.id),
    )
    .leftJoin(
      doctorCentres,
      and(
        eq(doctorCentres.doctorId, doctorSpecialties.doctorId),
        eq(doctorCentres.isActive, true),
      ),
    )
    .leftJoin(
      diagnosticCentres,
      and(
        eq(doctorCentres.centreId, diagnosticCentres.id),
        eq(diagnosticCentres.isActive, true),
      ),
    )
    .leftJoin(
      locations,
      eq(diagnosticCentres.locationId, locations.id),
    )
    .where(
      and(
        inArray(doctorSpecialties.doctorId, doctorIds),
        eq(doctors.isPublished, true),
        ...(search.centreId
          ? [eq(diagnosticCentres.id, search.centreId)]
          : []),
      ),
    );

  const doctorsById = new Map<string, PublicDoctor>(
    doctorRows.map((doctor) => [
      doctor.id,
      {
        ...doctor,
        specialties: [],
        centres: [],
      },
    ]),
  );

  for (const row of associationRows) {
    const doctor = doctorsById.get(row.doctorId);
    if (!doctor) continue;

    if (!doctor.specialties.some((specialty) => specialty.id === row.specialtyId)) {
      doctor.specialties.push({
        id: row.specialtyId,
        name: row.specialtyName,
        slug: row.specialtySlug,
      });
    }

    if (
      row.centreId &&
      row.centreName &&
      row.centreAddress &&
      row.locationId &&
      row.locationName &&
      row.locationSlug &&
      row.city &&
      row.district &&
      row.state &&
      !doctor.centres.some((centre) => centre.id === row.centreId)
    ) {
      doctor.centres.push({
        id: row.centreId,
        name: row.centreName,
        address: row.centreAddress,
        location: {
          id: row.locationId,
          name: row.locationName,
          slug: row.locationSlug,
          city: row.city,
          district: row.district,
          state: row.state,
        },
        consultationFeePaise: row.consultationFeePaise,
        timings: row.centreTimings,
      });
    }
  }

  return {
    data: [...doctorsById.values()],
    pagination: { limit: search.limit, offset: search.offset, total },
  };
}

export async function getDoctor(db: Database, doctorId: string) {
  const result = await searchDoctors(db, {
    doctorId,
    limit: 1,
    offset: 0,
  });
  return result.data[0] ?? null;
}

export async function getDiagnosticCentre(db: Database, centreId: string) {
  const [centre] = await db
    .select({
      id: diagnosticCentres.id,
      name: diagnosticCentres.name,
      address: diagnosticCentres.address,
      phoneNumbers: diagnosticCentres.phoneNumbers,
      sourceNote: diagnosticCentres.sourceNote,
      isDemo: diagnosticCentres.isDemo,
      location: {
        id: locations.id,
        name: locations.name,
        slug: locations.slug,
        city: locations.city,
        district: locations.district,
        state: locations.state,
      },
    })
    .from(diagnosticCentres)
    .innerJoin(locations, eq(diagnosticCentres.locationId, locations.id))
    .where(
      and(
        eq(diagnosticCentres.id, centreId),
        eq(diagnosticCentres.isActive, true),
        exists(
          db
            .select({ value: sql`1` })
            .from(doctorCentres)
            .innerJoin(doctors, eq(doctorCentres.doctorId, doctors.id))
            .where(
              and(
                eq(doctorCentres.centreId, diagnosticCentres.id),
                eq(doctorCentres.isActive, true),
                eq(doctors.isPublished, true),
                visibleProviderFilter(),
              ),
            ),
        ),
      ),
    )
    .limit(1);

  if (!centre) return null;

  const doctorResult = await searchDoctors(db, {
    centreId,
    limit: 100,
    offset: 0,
  });

  return { ...centre, doctors: doctorResult.data };
}

export async function listSpecialties(db: Database) {
  return db
    .selectDistinct({
      id: specialties.id,
      name: specialties.name,
      slug: specialties.slug,
    })
    .from(specialties)
    .innerJoin(
      doctorSpecialties,
      eq(specialties.id, doctorSpecialties.specialtyId),
    )
    .innerJoin(doctors, eq(doctorSpecialties.doctorId, doctors.id))
    .where(
      and(
        eq(doctors.isPublished, true),
        visibleProviderFilter(),
        participationExists(db),
      ),
    )
    .orderBy(asc(specialties.name));
}

export async function listLocations(db: Database) {
  return db
    .selectDistinct({
      id: locations.id,
      name: locations.name,
      slug: locations.slug,
      city: locations.city,
      district: locations.district,
      state: locations.state,
    })
    .from(locations)
    .innerJoin(
      diagnosticCentres,
      eq(locations.id, diagnosticCentres.locationId),
    )
    .innerJoin(
      doctorCentres,
      and(
        eq(diagnosticCentres.id, doctorCentres.centreId),
        eq(doctorCentres.isActive, true),
      ),
    )
    .innerJoin(doctors, eq(doctorCentres.doctorId, doctors.id))
    .where(
      and(
        eq(diagnosticCentres.isActive, true),
        eq(doctors.isPublished, true),
        visibleProviderFilter(),
      ),
    )
    .orderBy(asc(locations.name));
}

export async function listDiagnosticCentres(
  db: Database,
  pagination: { limit: number; offset: number },
) {
  const visibleCentre = and(
    eq(diagnosticCentres.isActive, true),
    exists(
      db
        .select({ value: sql`1` })
        .from(doctorCentres)
        .innerJoin(doctors, eq(doctorCentres.doctorId, doctors.id))
        .where(
          and(
            eq(doctorCentres.centreId, diagnosticCentres.id),
            eq(doctorCentres.isActive, true),
            eq(doctors.isPublished, true),
            visibleProviderFilter(),
          ),
        ),
    ),
  );
  const [centres, countRows] = await Promise.all([
    db
      .select({
        id: diagnosticCentres.id,
        name: diagnosticCentres.name,
        address: diagnosticCentres.address,
        phoneNumbers: diagnosticCentres.phoneNumbers,
        sourceNote: diagnosticCentres.sourceNote,
        isDemo: diagnosticCentres.isDemo,
        doctorCount: countDistinct(doctors.id),
        location: {
          id: locations.id,
          name: locations.name,
          slug: locations.slug,
          city: locations.city,
          district: locations.district,
          state: locations.state,
        },
      })
      .from(diagnosticCentres)
      .innerJoin(locations, eq(diagnosticCentres.locationId, locations.id))
      .innerJoin(
        doctorCentres,
        and(
          eq(diagnosticCentres.id, doctorCentres.centreId),
          eq(doctorCentres.isActive, true),
        ),
      )
      .innerJoin(doctors, eq(doctorCentres.doctorId, doctors.id))
      .where(
        and(
          visibleCentre,
          eq(doctors.isPublished, true),
          visibleProviderFilter(),
        ),
      )
      .groupBy(diagnosticCentres.id, locations.id)
      .orderBy(asc(diagnosticCentres.name))
      .limit(pagination.limit)
      .offset(pagination.offset),
    db
      .select({ total: count() })
      .from(diagnosticCentres)
      .where(visibleCentre),
  ]);
  const countRow = countRows[0];
  if (!countRow) {
    throw new Error("Diagnostic centre directory count query returned no result.");
  }

  return {
    data: centres,
    pagination: {
      ...pagination,
      total: countRow.total,
    },
  };
}
