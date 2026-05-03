// popup.js

const enabledSwitch = document.getElementById("enabledSwitch");
const domainInput = document.getElementById("domainInput");
const modeSelect = document.getElementById("modeSelect");
const saveBtn = document.getElementById("saveBtn");
const status = document.getElementById("status");


// ==============================
// Cargar estado al abrir popup
// ==============================
chrome.runtime.sendMessage({ action: "getState" }, (state) => {
  enabledSwitch.checked = state.enabled ?? false;
  domainInput.value = state.domain ?? "";
  modeSelect.value = state.mode ?? "click";
});


// ==============================
// Validación simple del dominio
// ==============================
function cleanDomain(input) {
  return input
    .trim()
    .replace(/^https?:\/\//, "") // quitar http://
    .replace(/\/.*$/, "");       // quitar rutas
}


// ==============================
// Guardar cambios
// ==============================
saveBtn.addEventListener("click", () => {
  const enabled = enabledSwitch.checked;
  const domain = cleanDomain(domainInput.value);
  const mode = modeSelect.value;

  if (!domain && enabled) {
    status.textContent = "Debes escribir un dominio para activar.";
    return;
  }

  chrome.runtime.sendMessage(
    { action: "update", enabled, domain, mode },
    (resp) => {
      status.textContent = "Guardado ✔";
      setTimeout(() => status.textContent = "", 1500);
    }
  );
});


// ==============================
// Al cambiar el switch, guardamos
// ==============================
enabledSwitch.addEventListener("change", () => {
  const enabled = enabledSwitch.checked;
  const domain = cleanDomain(domainInput.value);
  const mode = modeSelect.value;

  chrome.runtime.sendMessage(
    { action: "update", enabled, domain, mode }
  );
});
