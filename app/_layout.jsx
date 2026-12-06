import { Stack } from "expo-router";
import HelmetBridge from "../voice/HelmetBridge";
import RideBridge from "../rides/RideBridge";

export default function Layout() {
  return (
    <>
      <Stack
        screenOptions={{
          headerShown: false,
        }}
      />
      {/* Links the app to the helmet's voice assistant. Shows nothing on screen. */}
      <HelmetBridge />
        {/* Saves rides: resumes an unfinished ride, starts/ends rides with voice navigation. Shows nothing. */}
      <RideBridge />
    </>
  );
}