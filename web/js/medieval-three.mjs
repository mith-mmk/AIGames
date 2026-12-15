// Three.js loader for the medieval games series.
// Mirrors the medieval-game-collection loader: pinned version, CDN fallback,
// revision check, and a clear error when loading fails.

const VERSION = "0.186.1";
const SOURCES = [
    "https://cdn.jsdelivr.net/npm/three@" + VERSION + "/build/three.module.js",
    "https://unpkg.com/three@" + VERSION + "/build/three.module.js"
];

let pending = null;

export function loadThree() {
    if (pending) return pending;
    pending = (async () => {
        const errors = [];
        for (const url of SOURCES) {
            let timer = null;
            try {
                const library = await Promise.race([
                    import(url),
                    new Promise((resolve, reject) => {
                        timer = setTimeout(() => reject(new Error("timeout")), 15000);
                    })
                ]);
                if (timer) clearTimeout(timer);
                if (!library || library.REVISION !== "186" || typeof library.WebGLRenderer !== "function") {
                    throw new Error("unexpected Three.js revision: " + (library && library.REVISION));
                }
                return library;
            } catch (error) {
                if (timer) clearTimeout(timer);
                errors.push(new URL(url).hostname + ": " + String(error && error.message || error));
            }
        }
        pending = null;
        throw new Error("Three.js の読み込みに失敗しました (" + errors.join(" / ") + ")");
    })();
    return pending;
}