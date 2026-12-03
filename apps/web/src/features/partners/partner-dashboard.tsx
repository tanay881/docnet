"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import {
  loadPartnerDashboard,
  loadPartnerSession,
  PartnerRequestError,
  removePartnerDoctor,
  removePartnerService,
  signOutPartner,
  updatePartnerCentre,
  updatePartnerDoctor,
  updatePartnerService,
  uploadPartnerImage,
  createPartnerDoctor,
  createPartnerService,
  type PartnerAccount,
  type PartnerDashboard as PartnerDashboardData,
  type PartnerDoctor,
  type PartnerService,
} from "@/lib/partner";

type DoctorForm = {
  name: string;
  specialty: string;
  qualification: string;
  experienceYears: string;
  consultationFee: string;
  timings: string;
  imageUrl: string;
  imageFile: File | null;
};

type ServiceForm = {
  name: string;
  description: string;
  price: string;
  imageUrl: string;
  imageFile: File | null;
};

const emptyDoctor: DoctorForm = {
  name: "",
  specialty: "",
  qualification: "",
  experienceYears: "",
  consultationFee: "",
  timings: "",
  imageUrl: "",
  imageFile: null,
};

const emptyService: ServiceForm = {
  name: "",
  description: "",
  price: "",
  imageUrl: "",
  imageFile: null,
};

function priceToPaise(value: string): number | null {
  if (!value.trim()) return null;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0 || amount > 20_000_000) {
    throw new Error("Enter a valid non-negative price.");
  }
  return Math.round(amount * 100);
}

function priceFromPaise(value: number | null): string {
  return value === null ? "" : (value / 100).toFixed(2).replace(/\.00$/, "");
}

function ImagePreview({ src, label }: { src: string; label: string }) {
  if (!src) return null;
  return (
    <div
      className="partner-image-preview"
      role="img"
      aria-label={label}
      style={{ backgroundImage: `url("${src}")` }}
    />
  );
}

function PartnerBrand() {
  return (
    <Link className="brand" href="/" aria-label="DocNet home">
      <span className="brand-mark" aria-hidden="true">
        <span />
        <span />
      </span>
      <span>
        doc<span>net</span>
      </span>
    </Link>
  );
}

type DashboardSection = "centre" | "doctors" | "doctor-form" | "services";

export default function PartnerDashboard({
  section = "centre",
  doctorId,
}: {
  section?: DashboardSection;
  doctorId?: string;
}) {
  const router = useRouter();
  const [partner, setPartner] = useState<PartnerAccount | null>(null);
  const [dashboard, setDashboard] = useState<PartnerDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [centreName, setCentreName] = useState("");
  const [centreAddress, setCentreAddress] = useState("");
  const [centrePhones, setCentrePhones] = useState("");
  const [centreImageUrl, setCentreImageUrl] = useState("");
  const [centreImageFile, setCentreImageFile] = useState<File | null>(null);
  const [doctorForm, setDoctorForm] = useState<DoctorForm>(emptyDoctor);
  const [editingDoctor, setEditingDoctor] = useState<PartnerDoctor | null>(null);
  const [serviceForm, setServiceForm] = useState<ServiceForm>(emptyService);
  const [editingService, setEditingService] = useState<PartnerService | null>(
    null,
  );

  const refresh = useCallback(async () => {
    const result = await loadPartnerDashboard();
    setDashboard(result);
    if (result.centre) {
      setCentreName(result.centre.name);
      setCentreAddress(result.centre.address);
      setCentrePhones(result.centre.phoneNumbers.join(", "));
      setCentreImageUrl(result.centre.imageUrl ?? "");
    }
  }, []);

  useEffect(() => {
    let active = true;
    loadPartnerSession()
      .then(async ({ account }) => {
        if (!active) return;
        setPartner(account);
        if (account.status === "approved") {
          const result = await loadPartnerDashboard();
          if (!active) return;
          setDashboard(result);
          if (doctorId) {
            const doctor = result.doctors.find(
              (candidate) => candidate.id === doctorId,
            );
            if (!doctor) {
              setError("This doctor listing is no longer available.");
            } else if (!doctor.isOwned) {
              setError("Only doctor listings created by your centre can be edited.");
            } else {
              setEditingDoctor(doctor);
              setDoctorForm({
                name: doctor.name,
                specialty: doctor.specialties[0]?.name ?? "",
                qualification: doctor.qualification ?? "",
                experienceYears:
                  doctor.experienceYears === null
                    ? ""
                    : String(doctor.experienceYears),
                consultationFee: priceFromPaise(doctor.consultationFeePaise),
                timings: doctor.timings ?? "",
                imageUrl: doctor.imageUrl ?? "",
                imageFile: null,
              });
            }
          }
          if (result.centre) {
            setCentreName(result.centre.name);
            setCentreAddress(result.centre.address);
            setCentrePhones(result.centre.phoneNumbers.join(", "));
            setCentreImageUrl(result.centre.imageUrl ?? "");
          }
        }
      })
      .catch((cause: unknown) => {
        if (!active) return;
        if (cause instanceof PartnerRequestError && cause.status === 401) {
          router.replace("/partner");
          return;
        }
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not load the partner dashboard.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [doctorId, router]);

  const handleLogout = async () => {
    setError("");
    try {
      await signOutPartner();
      router.replace("/partner");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not sign out.",
      );
    }
  };

  const handleCentreSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const imageUrl = centreImageFile
        ? await uploadPartnerImage(centreImageFile)
        : centreImageUrl.trim() || null;
      await updatePartnerCentre({
        name: centreName,
        address: centreAddress,
        phoneNumbers: centrePhones
          .split(",")
          .map((phone) => phone.trim())
          .filter(Boolean),
        imageUrl,
      });
      setCentreImageUrl(imageUrl ?? "");
      setCentreImageFile(null);
      setNotice("Centre changes saved and submitted for DocNet review.");
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save centre details.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDoctorSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const imageUrl = doctorForm.imageFile
        ? await uploadPartnerImage(doctorForm.imageFile)
        : doctorForm.imageUrl.trim() || null;
      const experience = doctorForm.experienceYears.trim()
        ? Number(doctorForm.experienceYears)
        : null;
      if (
        experience !== null &&
        (!Number.isInteger(experience) || experience < 0 || experience > 80)
      ) {
        throw new Error("Enter a valid experience from 0 to 80 years.");
      }
      const input = {
        name: doctorForm.name,
        specialty: doctorForm.specialty,
        qualification: doctorForm.qualification.trim() || null,
        experienceYears: experience,
        imageUrl,
        consultationFeePaise: priceToPaise(doctorForm.consultationFee),
        timings: doctorForm.timings.trim() || null,
      };
      if (editingDoctor) {
        await updatePartnerDoctor(editingDoctor.id, input);
        setNotice("Doctor changes submitted for DocNet review.");
      } else {
        await createPartnerDoctor(input);
        setNotice("Doctor listing submitted for DocNet review.");
      }
      setDoctorForm(emptyDoctor);
      setEditingDoctor(null);
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save doctor listing.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDoctorRemove = async (doctor: PartnerDoctor) => {
    if (!window.confirm(`Remove ${doctor.name} from this centre?`)) return;
    setError("");
    setNotice("");
    try {
      await removePartnerDoctor(doctor.id);
      setNotice("Doctor removed from this centre.");
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not remove doctor.",
      );
    }
  };

  const handleServiceSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const imageUrl = serviceForm.imageFile
        ? await uploadPartnerImage(serviceForm.imageFile)
        : serviceForm.imageUrl.trim() || null;
      const input = {
        name: serviceForm.name,
        description: serviceForm.description.trim() || null,
        pricePaise: priceToPaise(serviceForm.price),
        imageUrl,
      };
      if (editingService) {
        await updatePartnerService(editingService.id, input);
        setNotice("Service changes submitted for DocNet review.");
      } else {
        await createPartnerService(input);
        setNotice("Service listing submitted for DocNet review.");
      }
      setServiceForm(emptyService);
      setEditingService(null);
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save service listing.",
      );
    } finally {
      setBusy(false);
    }
  };

  const editService = (service: PartnerService) => {
    setEditingService(service);
    setServiceForm({
      name: service.name,
      description: service.description ?? "",
      price: priceFromPaise(service.pricePaise),
      imageUrl: service.imageUrl ?? "",
      imageFile: null,
    });
    document.getElementById("partner-service-form")?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  };

  const handleServiceRemove = async (service: PartnerService) => {
    if (!window.confirm(`Remove ${service.name} from this centre?`)) return;
    setError("");
    setNotice("");
    try {
      await removePartnerService(service.id);
      setNotice("Service removed.");
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not remove service.",
      );
    }
  };

  const handleImageChange = (
    event: ChangeEvent<HTMLInputElement>,
    setFile: (file: File | null) => void,
  ) => {
    const file = event.target.files?.[0] ?? null;
    setError("");
    if (file && file.size > 5 * 1024 * 1024) {
      setError("Images must be 5 MB or smaller.");
      event.target.value = "";
      setFile(null);
      return;
    }
    setFile(file);
  };

  if (loading) {
    return (
      <main className="partner-page">
        <p className="partner-loading" role="status">
          Loading partner dashboard…
        </p>
      </main>
    );
  }

  if (partner?.status === "pending" || partner?.status === "rejected") {
    return (
      <main className="partner-page">
        <header className="partner-dashboard-header">
          <PartnerBrand />
          <button
            className="sign-in account-signout"
            onClick={() => void handleLogout()}
            type="button"
          >
            Sign out
          </button>
        </header>
        <section className="partner-pending-card">
          <span className="partner-review-icon" aria-hidden="true">
            {partner.status === "pending" ? "…" : "!"}
          </span>
          <p className="section-kicker">PARTNER ACCESS</p>
          <h1>
            {partner.status === "pending"
              ? "Your request is under review."
              : "Partner access was not approved."}
          </h1>
          <p>
            {partner.status === "pending"
              ? `DocNet is reviewing access for ${partner.centreName}. Your dashboard will unlock after approval.`
              : `Contact DocNet support if you believe access for ${partner.centreName} was rejected by mistake.`}
          </p>
          {error && <p className="partner-form-message error">{error}</p>}
          <Link className="text-link" href="/">
            Return to DocNet
          </Link>
        </section>
      </main>
    );
  }

  if (!dashboard?.centre) {
    return (
      <main className="partner-page">
        <p className="partner-form-message error" role="alert">
          {error || "Your centre details are unavailable."}
        </p>
        <Link href="/partner">Return to partner sign in</Link>
      </main>
    );
  }

  const pendingCount =
    Number(!dashboard.centre.isActive) +
    dashboard.doctors.filter((doctor) => !doctor.isPublished || !doctor.centreActive)
      .length +
    dashboard.services.filter((service) => !service.isActive).length;

  return (
    <main className="partner-page">
      <header className="partner-dashboard-header">
        <PartnerBrand />
        <div className="partner-dashboard-account">
          <span>{dashboard.centre.name}</span>
          <button
            className="sign-in account-signout"
            onClick={() => void handleLogout()}
            type="button"
          >
            Sign out
          </button>
        </div>
      </header>

      <div className="partner-dashboard-content">
        <div className="partner-dashboard-layout">
          <aside className="partner-dashboard-sidebar">
            <p className="partner-sidebar-label">WORKSPACE</p>
            <nav aria-label="Partner dashboard sections">
              <Link
                aria-current={section === "centre" ? "page" : undefined}
                href="/partner/dashboard"
              >
                Centre profile
              </Link>
              <Link
                aria-current={
                  section === "doctor-form" && !doctorId ? "page" : undefined
                }
                href="/partner/dashboard/doctors/new"
              >
                Add doctor
              </Link>
              <Link
                aria-current={
                  section === "doctors" ||
                  (section === "doctor-form" && Boolean(doctorId))
                    ? "page"
                    : undefined
                }
                href="/partner/dashboard/doctors"
              >
                Doctors <span>{dashboard.doctors.length}</span>
              </Link>
              <Link
                aria-current={section === "services" ? "page" : undefined}
                href="/partner/dashboard/services"
              >
                Diagnostic services <span>{dashboard.services.length}</span>
              </Link>
            </nav>
          </aside>

          <div className="partner-dashboard-main">
        <div className="partner-dashboard-heading">
          <div>
            <p className="section-kicker">CENTRE MANAGEMENT</p>
            <h1>Partner dashboard</h1>
            <p>
              Manage the information patients see for {dashboard.centre.name}.
            </p>
          </div>
          <Link
            className="button button-small"
            href={`/centres/${dashboard.centre.id}`}
            target="_blank"
          >
            View public profile ↗
          </Link>
        </div>

        <div className="partner-review-banner" role="note">
          <strong>{pendingCount} item{pendingCount === 1 ? "" : "s"} pending review</strong>
          <span>
            Changes stay hidden from patients until DocNet manually approves
            them. Editing an active centre or doctor temporarily unpublishes
            that listing while it is reviewed.
          </span>
        </div>
        {error && (
          <p className="partner-form-message error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="partner-form-message success" role="status">
            {notice}
          </p>
        )}

        <div className="partner-dashboard-workspace">
          <div className="partner-dashboard-sections">
        {section === "centre" && (
        <section className="partner-panel" id="partner-centre-profile">
          <div className="partner-panel-heading">
            <div>
              <p className="section-kicker">CENTRE INFORMATION</p>
              <h2>Company profile</h2>
            </div>
            <span className={`partner-status ${dashboard.centre.isActive ? "active" : ""}`}>
              {dashboard.centre.isActive ? "Published" : "Pending review"}
            </span>
          </div>
          <form className="partner-form partner-form-grid" onSubmit={handleCentreSave}>
            <label>
              Centre name
              <input
                maxLength={180}
                minLength={2}
                onChange={(event) => setCentreName(event.target.value)}
                required
                value={centreName}
              />
            </label>
            <label>
              Area and city
              <input
                disabled
                value={`${dashboard.centre.locationName}, ${dashboard.centre.city}, ${dashboard.centre.state}`}
              />
            </label>
            <label className="partner-form-full">
              Centre address
              <textarea
                maxLength={300}
                minLength={5}
                onChange={(event) => setCentreAddress(event.target.value)}
                required
                rows={2}
                value={centreAddress}
              />
            </label>
            <label className="partner-form-full">
              Phone numbers
              <input
                onChange={(event) => setCentrePhones(event.target.value)}
                placeholder="Comma-separated contact numbers"
                value={centrePhones}
              />
              <small>Enter up to five contact numbers, separated by commas.</small>
            </label>
            <label className="partner-form-full">
              Centre photo
              <input
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) =>
                  handleImageChange(event, setCentreImageFile)
                }
                type="file"
              />
              <small>JPEG, PNG, or WebP. Maximum 5 MB.</small>
            </label>
            <ImagePreview
              src={centreImageUrl}
              label={`Photo of ${dashboard.centre.name}`}
            />
            {centreImageFile && (
              <span className="partner-selected-file">
                Selected: {centreImageFile.name}
              </span>
            )}
            <div className="partner-form-actions partner-form-full">
              <button className="button button-small" disabled={busy}>
                {busy ? "Saving…" : "Save centre details"}
              </button>
            </div>
          </form>
        </section>
        )}

        {section === "doctors" && (
        <section className="partner-panel" id="partner-doctors">
          <div className="partner-panel-heading">
            <div>
              <p className="section-kicker">DOCTOR ROSTER</p>
              <h2>Doctors at your centre</h2>
            </div>
            <div className="partner-panel-heading-actions">
              <span>{dashboard.doctors.length} listed</span>
            </div>
          </div>
          {dashboard.doctors.length ? (
            <div className="partner-list">
              {dashboard.doctors.map((doctor) => (
                <article className="partner-list-row" key={doctor.id}>
                  <div className="partner-list-avatar" aria-hidden="true">
                    {doctor.name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("")}
                  </div>
                  <div className="partner-list-main">
                    <strong>{doctor.name}</strong>
                    <span>
                      {doctor.specialties.map((specialty) => specialty.name).join(", ")}
                      {doctor.timings ? ` · ${doctor.timings}` : ""}
                      {doctor.consultationFeePaise === null
                        ? " · Fee not provided"
                        : ` · ₹${priceFromPaise(doctor.consultationFeePaise)}`}
                    </span>
                  </div>
                  <span
                    className={`partner-status ${doctor.isPublished && doctor.centreActive ? "active" : ""}`}
                  >
                    {doctor.isPublished && doctor.centreActive
                      ? "Published"
                      : "Pending review"}
                  </span>
                  {doctor.isOwned && (
                    <div className="partner-list-actions">
                      <Link
                        className="partner-text-button"
                        href={`/partner/dashboard/doctors/${encodeURIComponent(doctor.id)}/edit`}
                      >
                        Edit
                      </Link>
                      <button
                        className="partner-text-button danger"
                        onClick={() => void handleDoctorRemove(doctor)}
                        type="button"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          ) : (
            <p className="partner-empty">No doctors are linked to this centre yet.</p>
          )}
        </section>
        )}

        {section === "doctor-form" && (!doctorId || editingDoctor) && (
        <section className="partner-panel" id="partner-doctor-form">
          <div className="partner-panel-heading">
            <div>
              <p className="section-kicker">DOCTOR ROSTER</p>
              <h2>{editingDoctor ? "Edit doctor listing" : "Add a doctor"}</h2>
            </div>
            <Link className="partner-text-button" href="/partner/dashboard/doctors">
              Back to doctors
            </Link>
          </div>
          <form
            className="partner-form partner-form-grid partner-editor"
            onSubmit={handleDoctorSubmit}
          >
            <label>
              Doctor name
              <input
                maxLength={160}
                minLength={2}
                onChange={(event) =>
                  setDoctorForm({ ...doctorForm, name: event.target.value })
                }
                required
                value={doctorForm.name}
              />
            </label>
            <label>
              Speciality
              <input
                maxLength={120}
                minLength={2}
                onChange={(event) =>
                  setDoctorForm({ ...doctorForm, specialty: event.target.value })
                }
                placeholder="e.g. Cardiologist"
                required
                value={doctorForm.specialty}
              />
            </label>
            <label className="partner-form-full">
              Qualifications
              <input
                maxLength={240}
                onChange={(event) =>
                  setDoctorForm({
                    ...doctorForm,
                    qualification: event.target.value,
                  })
                }
                placeholder="e.g. MBBS, MD"
                value={doctorForm.qualification}
              />
            </label>
            <label>
              Experience in years
              <input
                max={80}
                min={0}
                onChange={(event) =>
                  setDoctorForm({
                    ...doctorForm,
                    experienceYears: event.target.value,
                  })
                }
                type="number"
                value={doctorForm.experienceYears}
              />
            </label>
            <label>
              Consultation fee (₹)
              <input
                min={0}
                onChange={(event) =>
                  setDoctorForm({
                    ...doctorForm,
                    consultationFee: event.target.value,
                  })
                }
                step="0.01"
                type="number"
                value={doctorForm.consultationFee}
              />
            </label>
            <label className="partner-form-full">
              Consultation timings
              <input
                maxLength={180}
                onChange={(event) =>
                  setDoctorForm({ ...doctorForm, timings: event.target.value })
                }
                placeholder="e.g. Monday, 5:00 PM–7:00 PM"
                value={doctorForm.timings}
              />
            </label>
            <label className="partner-form-full">
              Doctor photo
              <input
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) =>
                  handleImageChange(event, (imageFile) =>
                    setDoctorForm({ ...doctorForm, imageFile }),
                  )
                }
                type="file"
              />
            </label>
            <ImagePreview
              src={doctorForm.imageUrl}
              label={`Photo of ${doctorForm.name || "doctor"}`}
            />
            {doctorForm.imageFile && (
              <span className="partner-selected-file">
                Selected: {doctorForm.imageFile.name}
              </span>
            )}
            <div className="partner-form-actions partner-form-full">
              <button className="button button-small" disabled={busy}>
                {busy
                  ? "Saving…"
                  : editingDoctor
                    ? "Save doctor changes"
                    : "Add doctor for review"}
              </button>
            </div>
          </form>
        </section>
        )}

        {section === "services" && (
        <section className="partner-panel" id="partner-services">
          <div className="partner-panel-heading">
            <div>
              <p className="section-kicker">TESTS AND TREATMENTS</p>
              <h2>Diagnostic services</h2>
            </div>
            <span>{dashboard.services.length} listed</span>
          </div>
          {dashboard.services.length ? (
            <div className="partner-list">
              {dashboard.services.map((service) => (
                <article className="partner-list-row" key={service.id}>
                  <div className="partner-list-avatar" aria-hidden="true">+</div>
                  <div className="partner-list-main">
                    <strong>{service.name}</strong>
                    <span>
                      {service.description || "No description"}
                      {service.pricePaise === null
                        ? " · Price not provided"
                        : ` · ₹${priceFromPaise(service.pricePaise)}`}
                    </span>
                  </div>
                  <span className={`partner-status ${service.isActive ? "active" : ""}`}>
                    {service.isActive ? "Published" : "Pending review"}
                  </span>
                  <div className="partner-list-actions">
                    <button
                      className="partner-text-button"
                      onClick={() => editService(service)}
                      type="button"
                    >
                      Edit
                    </button>
                    <button
                      className="partner-text-button danger"
                      onClick={() => void handleServiceRemove(service)}
                      type="button"
                    >
                      Remove
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <p className="partner-empty">
              No services are listed for this centre yet.
            </p>
          )}
          <form
            className="partner-form partner-form-grid partner-editor"
            id="partner-service-form"
            onSubmit={handleServiceSubmit}
          >
            <div className="partner-editor-heading partner-form-full">
              <h3>{editingService ? "Edit service" : "Add a service"}</h3>
              {editingService && (
                <button
                  className="partner-text-button"
                  onClick={() => {
                    setEditingService(null);
                    setServiceForm(emptyService);
                  }}
                  type="button"
                >
                  Cancel edit
                </button>
              )}
            </div>
            <label className="partner-form-full">
              Test or service name
              <input
                maxLength={160}
                minLength={2}
                onChange={(event) =>
                  setServiceForm({ ...serviceForm, name: event.target.value })
                }
                required
                value={serviceForm.name}
              />
            </label>
            <label className="partner-form-full">
              Description
              <textarea
                maxLength={500}
                onChange={(event) =>
                  setServiceForm({
                    ...serviceForm,
                    description: event.target.value,
                  })
                }
                rows={2}
                value={serviceForm.description}
              />
            </label>
            <label>
              Price (₹)
              <input
                min={0}
                onChange={(event) =>
                  setServiceForm({ ...serviceForm, price: event.target.value })
                }
                step="0.01"
                type="number"
                value={serviceForm.price}
              />
            </label>
            <label>
              Service image
              <input
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) =>
                  handleImageChange(event, (imageFile) =>
                    setServiceForm({ ...serviceForm, imageFile }),
                  )
                }
                type="file"
              />
            </label>
            <ImagePreview
              src={serviceForm.imageUrl}
              label={`Image for ${serviceForm.name || "service"}`}
            />
            {serviceForm.imageFile && (
              <span className="partner-selected-file">
                Selected: {serviceForm.imageFile.name}
              </span>
            )}
            <div className="partner-form-actions partner-form-full">
              <button className="button button-small" disabled={busy}>
                {busy
                  ? "Saving…"
                  : editingService
                    ? "Save service changes"
                    : "Add service for review"}
              </button>
            </div>
          </form>
        </section>
        )}

        <p className="partner-dashboard-note">
          DocNet reviews submitted listings before publication. Ensure doctor
          credentials, fees, timings, and service information are accurate and
          have permission to be shared.
        </p>
          </div>
        </div>
          </div>
        </div>
      </div>
    </main>
  );
}
