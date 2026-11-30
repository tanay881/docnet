"use client";

import { useEffect, useState } from "react";

const defaultLocation = "Howrah";
const cacheKey = "docnet-detected-district";

type GeocodingResponse = {
  address?: {
    city_district?: string;
    city?: string;
    county?: string;
    municipality?: string;
    state_district?: string;
    town?: string;
    village?: string;
  };
};

function getCachedDistrict(latitude: number, longitude: number) {
  try {
    const cached = window.localStorage.getItem(cacheKey);
    if (!cached) return null;

    const value: unknown = JSON.parse(cached);
    if (
      typeof value !== "object" ||
      value === null ||
      !("latitude" in value) ||
      !("longitude" in value) ||
      !("district" in value) ||
      typeof value.latitude !== "number" ||
      typeof value.longitude !== "number" ||
      typeof value.district !== "string"
    ) {
      return null;
    }

    return Math.round(value.latitude * 100) === Math.round(latitude * 100) &&
      Math.round(value.longitude * 100) === Math.round(longitude * 100)
      ? value.district
      : null;
  } catch {
    return null;
  }
}

export function LocationIndicator() {
  const [location, setLocation] = useState(defaultLocation);

  useEffect(() => {
    if (!navigator.geolocation) return;

    let active = true;
    const watchId = navigator.geolocation.watchPosition(
      async (position) => {
        const { latitude, longitude } = position.coords;
        const cachedDistrict = getCachedDistrict(latitude, longitude);
        if (cachedDistrict) {
          setLocation(cachedDistrict);
          return;
        }

        const params = new URLSearchParams({
          format: "jsonv2",
          lat: String(latitude),
          lon: String(longitude),
          zoom: "8",
          addressdetails: "1",
        });

        try {
          const response = await fetch(
            `https://nominatim.openstreetmap.org/reverse?${params.toString()}`,
            { headers: { "Accept-Language": "en" } },
          );
          if (!response.ok) {
            throw new Error(
              `OpenStreetMap reverse geocoding returned HTTP ${response.status}.`,
            );
          }
          const result = (await response.json()) as GeocodingResponse;
          if (!active) return;

          const district =
            result.address?.state_district ??
            result.address?.county ??
            result.address?.city_district ??
            result.address?.municipality ??
            result.address?.city ??
            result.address?.town ??
            result.address?.village;

          if (!district) return;

          setLocation(district);
          window.localStorage.setItem(
            cacheKey,
            JSON.stringify({
              latitude: Math.round(latitude * 1000) / 1000,
              longitude: Math.round(longitude * 1000) / 1000,
              district,
            }),
          );
        } catch (error: unknown) {
          console.error("Could not resolve the detected district.", error);
        }
      },
      (error) => {
        if (error.code !== error.PERMISSION_DENIED) {
          console.warn("Could not detect the visitor's location.", error);
        }
      },
      { enableHighAccuracy: false, maximumAge: 300_000, timeout: 10_000 },
    );

    return () => {
      active = false;
      navigator.geolocation.clearWatch(watchId);
    };
  }, []);

  return (
    <div
      aria-live="polite"
      className="location-indicator"
      title={`Detected location: ${location}`}
    >
      <span>in {location}</span>
    </div>
  );
}
