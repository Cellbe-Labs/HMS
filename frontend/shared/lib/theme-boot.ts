// Not a client module: the root layout (a server component) inlines this script.
export const THEME_STORAGE_KEY = "hospital-theme";

// Runs before first paint so night-shift users never see a white flash.
export const TEXT_SIZE_STORAGE_KEY = "hospital-text-size";
export const themeBootScript = `try{if(localStorage.getItem("${THEME_STORAGE_KEY}")==="dark")document.documentElement.dataset.theme="dark";var t=localStorage.getItem("${TEXT_SIZE_STORAGE_KEY}");if(t==="small"||t==="large")document.documentElement.dataset.textSize=t}catch(e){}`;
