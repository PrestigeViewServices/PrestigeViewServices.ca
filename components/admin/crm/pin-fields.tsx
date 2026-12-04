"use client";

import { useState } from "react";
import { LocateFixed, MapPin } from "lucide-react";
import { btnGhost, hint, input, label } from "./styles";

/**
 * Map pin inputs. Leave both blank and the server looks the address up in
 * the local civic-address table. "Use my location" is for standing at the
 * property with a phone when the address did not match.
 */
export function PinFields({
  lat,
  lng,
  source,
  idPrefix,
}: {
  lat: number | null;
  lng: number | null;
  source: string | null;
  idPrefix: string;
}) {
  const [open, setOpen] = useState(false);
  const [la, setLa] = useState(lat === null ? "" : String(lat));
  const [lo, setLo] = useState(lng === null ? "" : String(lng));
  const [msg, setMsg] = useState("");

  const locate = () => {
    if (!navigator.geolocation) return setMsg("This device cannot share its location.");
    setMsg("Finding you...");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLa(pos.coords.latitude.toFixed(6));
        setLo(pos.coords.longitude.toFixed(6));
        setMsg("Pin set to where you are standing. Save to keep it.");
      },
      () => setMsg("Could not get a location. Check the browser's location permission."),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const where =
    lat === null
      ? "No map pin yet"
      : source === "manual"
        ? "Pin set by hand"
        : source === "jobber"
          ? "Pin from Jobber"
          : "Pin matched from the address";

  return (
    <div className="rounded-lg border border-white/[0.06] bg-white/[0.015] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={`flex items-center gap-1.5 text-[12.5px] ${lat === null ? "text-amber-200" : "text-slate-300"}`}>
          <MapPin className="h-3.5 w-3.5" />
          {where}
        </p>
        <button type="button" className={btnGhost} onClick={() => setOpen((o) => !o)}>
          {open ? "Hide pin" : "Set pin by hand"}
        </button>
      </div>
      {/* Always submitted, so an untouched pin is kept and a cleared one is re-matched. */}
      <div className={open ? "mt-3 grid gap-3 sm:grid-cols-3" : "hidden"}>
        <div>
          <label className={label} htmlFor={`${idPrefix}-lat`}>Latitude</label>
          <input id={`${idPrefix}-lat`} name="lat" inputMode="decimal" value={la} onChange={(e) => setLa(e.target.value)} className={input} placeholder="45.8970" />
        </div>
        <div>
          <label className={label} htmlFor={`${idPrefix}-lng`}>Longitude</label>
          <input id={`${idPrefix}-lng`} name="lng" inputMode="decimal" value={lo} onChange={(e) => setLo(e.target.value)} className={input} placeholder="-77.2830" />
        </div>
        <div className="flex items-end">
          <button type="button" onClick={locate} className="inline-flex h-10 items-center gap-1.5 rounded-md border border-white/[0.09] px-3 text-[13px] text-slate-200 hover:bg-white/[0.06]">
            <LocateFixed className="h-4 w-4" /> Use my location
          </button>
        </div>
        {msg && <p className={`${hint} sm:col-span-3`}>{msg}</p>}
      </div>
    </div>
  );
}
