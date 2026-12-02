import { render } from "solid-js/web";
import "@fontsource-variable/nunito";
import "./style.css";
import App from "./App";

render(() => <App />, document.getElementById("root"));
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
