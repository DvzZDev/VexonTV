import { render } from "preact"
import "@fontsource/geist/latin-400.css"
import "@fontsource/geist/latin-500.css"
import "@fontsource/geist/latin-600.css"
import "@fontsource/geist/latin-700.css"
import "./styles/app.css"
import { App } from "./app"
import { registerTizenKeys } from "./core/tizen"

registerTizenKeys()

render(<App />, document.getElementById("app") as HTMLElement)

const splash = document.getElementById("splash")
if (splash) {
    splash.classList.add("off")
    setTimeout(() => {
        if (splash.parentNode) splash.parentNode.removeChild(splash)
    }, 300)
}
