// voice/HelmetBridge.jsx — put once in app/_layout.jsx. Renders nothing; see helmetLink.js.
import { useHelmetBridge } from "./helmetLink";

export default function HelmetBridge(props) {
  useHelmetBridge(props);
  return null;
}
