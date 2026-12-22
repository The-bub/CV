import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/fraunces/opsz-italic.css";
import "@fontsource-variable/inter";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";

import "../../src/index.css";
import "./proto.css";
import Page from "./Page";

export function mount(id, loadScene) {
  createRoot(document.getElementById("root")).render(
    <StrictMode>
      <Page id={id} loadScene={loadScene} />
    </StrictMode>,
  );
}
