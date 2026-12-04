import { getSupabaseAdmin, nowInIst } from "./supabase.js";

export interface NearbyClinicOption {
  doctorClinicId: string;
  doctor: { id: string; fullName: string; qualification: string; registrationNumber: string; photoUrl: string | null };
  clinic: { id: string; name: string; address: string; city: string };
  consultationFee: number;
  distanceKm: number | null;
  nextSlot: { date: string; startTime: string } | null;
  video: boolean;
  physical: boolean;
}

interface Row {
  id: string;
  consultation_fee: number;
  doctor: {
    id: string;
    full_name: string;
    qualification: string;
    registration_number: string;
    photo_url: string | null;
    consultation_mode: "BOTH" | "PHYSICAL_ONLY";
    verification_status: string;
  };
  clinic: {
    id: string;
    name: string;
    address: string;
    city: string;
    latitude: number | null;
    longitude: number | null;
    verification_status: string;
  };
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}

/**
 * Verified doctors (at verified, active clinics) with the given specialty,
 * sorted by distance (when we know where the patient is), then next free slot.
 */
export async function findNearbyClinics(
  specialtySlug: string,
  location: { lat: number; lng: number } | null,
  limit = 5,
): Promise<NearbyClinicOption[]> {
  const supabase = getSupabaseAdmin();

  const { data: specialty } = await supabase.from("specialties").select("id").eq("slug", specialtySlug).maybeSingle<{ id: string }>();
  if (!specialty) return [];

  const { data: links, error: linksError } = await supabase
    .from("doctor_specialties")
    .select("doctor_id")
    .eq("specialty_id", specialty.id);
  if (linksError) throw linksError;
  const doctorIds = (links ?? []).map((l: { doctor_id: string }) => l.doctor_id);
  if (doctorIds.length === 0) return [];

  const { data: rows, error } = await supabase
    .from("doctor_clinics")
    .select(
      "id, consultation_fee, doctor:doctors!inner(id, full_name, qualification, registration_number, photo_url, consultation_mode, verification_status), clinic:clinics!inner(id, name, address, city, latitude, longitude, verification_status)",
    )
    .eq("is_active", true)
    .in("doctor_id", doctorIds)
    .eq("doctor.verification_status", "VERIFIED")
    .eq("clinic.verification_status", "VERIFIED")
    .returns<Row[]>();
  if (error) throw error;
  if (!rows || rows.length === 0) return [];

  const { date: today, time: nowTime } = nowInIst();
  const { data: slots, error: slotsError } = await supabase
    .from("appointment_slots")
    .select("doctor_clinic_id, date, start_time")
    .in(
      "doctor_clinic_id",
      rows.map((r) => r.id),
    )
    .eq("status", "OPEN")
    .gte("date", today)
    .order("date", { ascending: true })
    .order("start_time", { ascending: true })
    .limit(2000);
  if (slotsError) throw slotsError;

  const nextSlot = new Map<string, { date: string; startTime: string }>();
  for (const s of (slots ?? []) as { doctor_clinic_id: string; date: string; start_time: string }[]) {
    if (s.date === today && s.start_time <= nowTime) continue; // already passed today
    if (!nextSlot.has(s.doctor_clinic_id)) nextSlot.set(s.doctor_clinic_id, { date: s.date, startTime: s.start_time });
  }

  const options: NearbyClinicOption[] = rows.map((r) => ({
    doctorClinicId: r.id,
    doctor: {
      id: r.doctor.id,
      fullName: r.doctor.full_name,
      qualification: r.doctor.qualification,
      registrationNumber: r.doctor.registration_number,
      photoUrl: r.doctor.photo_url,
    },
    clinic: { id: r.clinic.id, name: r.clinic.name, address: r.clinic.address, city: r.clinic.city },
    consultationFee: Number(r.consultation_fee),
    distanceKm:
      location && r.clinic.latitude != null && r.clinic.longitude != null
        ? Math.round(haversineKm(location.lat, location.lng, r.clinic.latitude, r.clinic.longitude) * 10) / 10
        : null,
    nextSlot: nextSlot.get(r.id) ?? null,
    video: r.doctor.consultation_mode === "BOTH",
    physical: true,
  }));

  const slotKey = (o: NearbyClinicOption) => (o.nextSlot ? `${o.nextSlot.date} ${o.nextSlot.startTime}` : "9999");
  options.sort((a, b) => {
    // Bucket distance to 2 km so a slot today beats one 300 m closer next week.
    const da = a.distanceKm == null ? Infinity : Math.floor(a.distanceKm / 2);
    const db = b.distanceKm == null ? Infinity : Math.floor(b.distanceKm / 2);
    if (da !== db) return da - db;
    return slotKey(a).localeCompare(slotKey(b));
  });

  return options.slice(0, limit);
}
