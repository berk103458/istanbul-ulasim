import { setWorkerCount, setWorkerUrl } from "maplibre-gl";
import mapWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url&no-inline";
import "maplibre-gl/dist/maplibre-gl.css";
import "./styles/tokens.css";
import "./styles/layout.css";
import "./styles/components.css";
import "./styles/map.css";
import "./styles/appearance.css";
import "./styles/places.css";
import "./styles/spacious.css";
import { bootstrap } from "./app/bootstrap.js";

setWorkerUrl(mapWorkerUrl);
setWorkerCount(2);
bootstrap();
