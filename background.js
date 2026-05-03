// background.js (Manifest V3)

// CONFIGURACIÓN
const ALLOW_RULE_ID = 1000;
const BLOCK_RULE_ID = 1001;
const CLOSE_TIMEOUT_MS = 1000; // 10 segundos

// Estado global en memoria
let globalState = {
  enabled: false,
  domain: "",
  mode: "click"
};

// Mapa de temporizadores { tabId: timeoutId }
const closingTimers = new Map();

function escapeDomainForRegex(domain) {
  return domain.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isUrlAllowed(url, domain) {
  if (!domain || !url) return false;
  if (url.startsWith("chrome://") || url.startsWith("edge://") || url.startsWith("about:") || url.startsWith("chrome-extension://")) {
    return true;
  }
  const escaped = escapeDomainForRegex(domain);
  const regex = new RegExp(`^https?://([^/]*\\.)?${escaped}(?:/|$)`, 'i');
  return regex.test(url);
}

function generateRules(domain, mode = "click") {
  if (!domain) return [];
  const escaped = escapeDomainForRegex(domain);
  const allowRegex = `^https?://([^/]*\\.)?${escaped}(?:/|$)`;
  const commonTypes = ["main_frame", "sub_frame", "script", "image", "xmlhttprequest", "stylesheet", "object", "other"];
  
  const allowRule = {
    id: ALLOW_RULE_ID,
    priority: 1,
    action: { type: "allow" },
    condition: { regexFilter: allowRegex, resourceTypes: mode === "strict" ? commonTypes : ["main_frame"] }
  };
  const blockRule = {
    id: BLOCK_RULE_ID,
    priority: 1,
    action: { type: "block" },
    condition: { regexFilter: ".*", resourceTypes: mode === "strict" ? commonTypes : ["main_frame"] }
  };
  return [allowRule, blockRule];
}

/**
 * APLICA REGLAS Y GESTIONA ESTADO
 * CORRECCIÓN CLAVE AQUÍ: Si desactivamos, limpiamos timers pendientes.
 */
async function applyRules(enabled, domain, mode = "click") {
  globalState = { enabled, domain, mode };

  // --- CORRECCIÓN CRÍTICA PARA EL BUCLE ---
  // Si la orden es DESACTIVAR, cancelamos cualquier cierre pendiente
  // que se haya programado por error durante el arranque.
  if (!enabled) {
    console.log("[Safety] Desactivando: Cancelando todos los cierres pendientes.");
    closingTimers.forEach((timerId) => clearTimeout(timerId));
    closingTimers.clear();
  }
  // ----------------------------------------

  try {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: [ALLOW_RULE_ID, BLOCK_RULE_ID]
    });

    if (!enabled || !domain) {
      return;
    }

    const rules = generateRules(domain, mode);
    await chrome.declarativeNetRequest.updateDynamicRules({
      addRules: rules
    });
    console.log(`[dNR] Bloqueo activo. Permitido: ${domain}`);

  } catch (err) {
    console.error("[dNR] Error:", err);
  }
}

/* =============================================================================
   SEGURIDAD AL INICIO (STARTUP)
   ============================================================================= */

// 1. Al abrir Chrome: FORZAR APAGADO
chrome.runtime.onStartup.addListener(async () => {
  console.log(">> Navegador iniciado: Forzando APAGADO de seguridad.");
  const data = await chrome.storage.sync.get(["domain", "mode"]);
  
  // Guardamos en storage que está apagado
  await chrome.storage.sync.set({ enabled: false });
  
  // Aplicamos reglas de apagado (esto disparará la limpieza de timers)
  await applyRules(false, data.domain || "", data.mode || "click");
});

// 2. Al Instalar/Actualizar: FORZAR APAGADO
chrome.runtime.onInstalled.addListener(async () => {
  const data = await chrome.storage.sync.get(["domain", "mode"]);
  await chrome.storage.sync.set({ enabled: false });
  await applyRules(false, data.domain || "", data.mode || "click");
});

// 3. Al despertar el Service Worker (uso normal): RESTAURAR ESTADO
(async function initOnWakeUp(){
  try {
    const data = await chrome.storage.sync.get(["enabled","domain","mode"]);
    // Aquí podría leer "true" antes de que onStartup lea "false",
    // pero gracias a la corrección en applyRules(), cuando onStartup corra
    // cancelará cualquier timer que esta función haya creado.
    await applyRules(data.enabled || false, data.domain || "", data.mode || "click");
  } catch (err) {
    console.error("[init] Error:", err);
  }
})();

/* =============================================================================
   MENSAJERÍA
   ============================================================================= */
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === "update") {
    const { enabled, domain, mode } = msg;
    chrome.storage.sync.set({ enabled, domain, mode }, () => {
      applyRules(enabled, domain, mode);
      sendResponse({ ok: true });
    });
    return true;
  }
  if (msg.action === "getState") {
    chrome.storage.sync.get(["enabled","domain","mode"], (data) => sendResponse(data));
    return true;
  }
});

/* =============================================================================
   WATCHDOG (Cierre de pestañas)
   ============================================================================= */

function scheduleTabClose(tabId) {
  if (closingTimers.has(tabId)) return;

  console.log(`[Watchdog] Pestaña ${tabId} marcada para cierre en 10s`);
  const timerId = setTimeout(() => {
    chrome.tabs.remove(tabId).catch(() => {});
    closingTimers.delete(tabId);
  }, CLOSE_TIMEOUT_MS);

  closingTimers.set(tabId, timerId);
}

function cancelTabClose(tabId) {
  if (closingTimers.has(tabId)) {
    clearTimeout(closingTimers.get(tabId));
    closingTimers.delete(tabId);
  }
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!globalState.enabled || !globalState.domain) {
    cancelTabClose(tabId);
    return;
  }

  if (changeInfo.url || changeInfo.status === 'complete') {
    const currentUrl = tab.url;
    if (isUrlAllowed(currentUrl, globalState.domain)) {
      cancelTabClose(tabId);
    } else {
      scheduleTabClose(tabId);
    }
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  if (closingTimers.has(tabId)) {
    clearTimeout(closingTimers.get(tabId));
    closingTimers.delete(tabId);
  }
});