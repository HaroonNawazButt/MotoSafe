// rides/RideBridge.jsx — put once in app/_layout.jsx. Shows nothing.
//  • when a rider is logged in: resumes an unfinished ride, uploads rides saved offline
//  • voice navigation starts → a ride starts (if none is running); navigation ends → that ride ends and is saved
import { useEffect, useRef } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "../config/firebaseConfig";
import { onNavState } from "../voice/navVoice";
import { startRide, endRide, restoreRides, onRideState } from "./rideTracker";

export default function RideBridge() {
  const rideRef = useRef({ active: false });

  useEffect(() => onAuthStateChanged(auth, (user) => { if (user) restoreRides(); }), []);

  useEffect(() => onRideState((st) => { rideRef.current = st; }), []);

  useEffect(() => {
    let wasNavigating = false;
    return onNavState((nav) => {
      const navigating = !!nav.active && nav.phase !== "routing";
      if (navigating && !wasNavigating) {
        startRide({ source: "nav", destination: nav.destination || "" });
      } else if (navigating && nav.destination && rideRef.current.active && rideRef.current.destination !== nav.destination) {
        startRide({ destination: nav.destination });        // rerouted to a new place: just update the name
      }
      if (!nav.active && wasNavigating && rideRef.current.active && rideRef.current.source === "nav") {
        endRide();                                           // arrived or stopped navigation
      }
      if (nav.phase !== "routing") wasNavigating = navigating;
    });
  }, []);

  return null;
}
