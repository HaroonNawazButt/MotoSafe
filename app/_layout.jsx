import { Stack } from "expo-router";
import HelmetBridge from "../voice/HelmetBridge";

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
    </>
  );
}