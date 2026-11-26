/*
 * Homematic – automatische Raumklima-Ansicht für Home Assistant
 * Enthält: eigene Raumkarte (custom:homematic-raum) + View-Strategie (custom:homematic)
 * Keine weiteren Abhängigkeiten (button-card wird nicht mehr benötigt).
 *
 * Installation:
 *   1. Datei nach /config/www/homematic-strategy.js kopieren
 *   2. Einstellungen → Dashboards → ⋮ → Ressourcen:
 *        URL: /local/homematic-strategy.js?v=5   Typ: JavaScript-Modul
 *   3. View im Dashboard (Raw-Editor):
 *        views:
 *          - title: Heizung
 *            path: homematic
 *            icon: mdi:radiator
 *            strategy:
 *              type: custom:homematic
 *              # debug: true      ← zeigt gefundene Entitäten je Raum
 *              # feuchte_max: 60  ← Feuchte darüber wird rot angezeigt
 */

const VERSION = "5";
const DE1 = { minimumFractionDigits: 1, maximumFractionDigits: 1 };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* ------------------------------------------------------------------ */
/*  Ventilwert in % aus sensor.*, number.* oder valve.*                */
/* ------------------------------------------------------------------ */
function ventilProzent(st) {
  if (!st) return null;
  if (st.entity_id.startsWith("valve.")) {
    const p = parseFloat(st.attributes.current_position);
    return isNaN(p) ? null : p;
  }
  let v = parseFloat(st.state);
  if (isNaN(v)) return null;
  if (st.attributes.unit_of_measurement !== "%" && v <= 1) v *= 100;
  return v;
}

/* ------------------------------------------------------------------ */
/*  Raumkarte                                                          */
/* ------------------------------------------------------------------ */
const STYLE = `
  :host { display: block; height: 100%; }
  ha-card {
    --hm-heat: var(--state-climate-heat-color, #ff8100);
    height: 100%; box-sizing: border-box; position: relative; overflow: hidden;
    padding: 14px 16px; cursor: pointer;
    display: flex; flex-direction: column; justify-content: space-between; gap: 6px;
  }
  ha-card.heizt::before {
    content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 3px; background: var(--hm-heat);
  }
  .kopf { display: flex; flex-direction: row; justify-content: flex-start; align-items: center;
          gap: 10px; min-width: 0; text-align: left; }
  .ico { flex: none; width: 32px; height: 32px; border-radius: 50%;
         display: flex; align-items: center; justify-content: center;
         background: rgba(var(--rgb-primary-color, 3, 169, 244), 0.15);
         color: var(--primary-color); --mdc-icon-size: 18px; }
  .name { flex: 1 1 auto; min-width: 0; font-size: 15px; font-weight: 500;
          color: var(--primary-text-color);
          white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .mitte { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  .ist { font-size: 32px; font-weight: 300; line-height: 1; color: var(--primary-text-color);
         white-space: nowrap; }
  .ist .einheit { font-size: 15px; vertical-align: top; margin-left: 2px; opacity: 0.6; }
  .info { text-align: right; font-size: 11px; line-height: 14px; white-space: nowrap;
          color: var(--secondary-text-color); }
  .fuss { display: flex; justify-content: space-between; align-items: center;
          font-size: 13px; color: var(--secondary-text-color); min-height: 16px; }
  .wert { display: flex; align-items: center; gap: 4px; line-height: 16px; }
  .wert ha-icon { --mdc-icon-size: 16px; display: flex; }
  .wert.warn { color: var(--error-color, #db4437); }
  .bar { height: 4px; border-radius: 2px; background: var(--divider-color); overflow: hidden; }
  .bar.leer { visibility: hidden; }
  .fill { height: 100%; background: var(--hm-heat); transition: width 0.5s; }
  .fill.zu { background: var(--disabled-text-color); }
`;

class HomematicRaumCard extends HTMLElement {
  setConfig(config) {
    if (!config.klima) throw new Error("homematic-raum: 'klima' fehlt");
    this._config = { ventile: [], ...config };
    this._config.ventile = [].concat(this._config.ventile || []);
    this._sig = null;
    if (!this.shadowRoot) {
      this.attachShadow({ mode: "open" });
      this.shadowRoot.innerHTML = `<style>${STYLE}</style><ha-card></ha-card>`;
      this.shadowRoot.querySelector("ha-card").addEventListener("click", () => {
        this.dispatchEvent(new CustomEvent("hass-more-info", {
          detail: { entityId: this._config.klima }, bubbles: true, composed: true,
        }));
      });
    }
    if (this._hass) this._render();
  }

  set hass(hass) {
    this._hass = hass;
    this._render();
  }

  getCardSize() { return 3; }
  getGridOptions() { return { columns: this._config?.spalten || 6, rows: 3, min_rows: 3 }; }

  _render() {
    const h = this._hass, c = this._config;
    if (!h || !c) return;
    const ids = [c.klima, c.temp, c.feuchte, ...c.ventile].filter(Boolean);
    const sig = ids.map((id) => h.states[id]);
    if (this._sig && sig.every((s, i) => s === this._sig[i])) return;   // nichts geändert
    this._sig = sig;

    const card = this.shadowRoot.querySelector("ha-card");
    const k = h.states[c.klima];
    if (!k) {
      card.innerHTML = `<div class="kopf"><span class="name">${esc(c.name)}</span></div>
        <div class="info" style="text-align:left">${esc(c.klima)} nicht gefunden</div>`;
      return;
    }
    const a = k.attributes;

    // Ist-Temperatur
    const tSt = c.temp && h.states[c.temp];
    const ist = parseFloat(tSt ? tSt.state : a.current_temperature);

    // Luftfeuchtigkeit
    const fSt = c.feuchte && h.states[c.feuchte];
    const feuchte = parseFloat(fSt ? fSt.state : (a.current_humidity ?? a.humidity));

    // Infos rechts: Zustand, Voreinstellung, Soll
    const info = [];
    info.push(h.formatEntityState ? h.formatEntityState(k) : k.state);
    if (a.preset_mode && a.preset_mode !== "none")
      info.push(h.formatEntityAttributeValue ? h.formatEntityAttributeValue(k, "preset_mode") : a.preset_mode);
    const soll = parseFloat(a.temperature);
    if (k.state !== "off" && !isNaN(soll)) info.push("Soll " + soll.toLocaleString("de-DE", DE1) + "°");

    // Ventil (Mittelwert)
    const vals = c.ventile.map((id) => ventilProzent(h.states[id])).filter((v) => v !== null);
    const ventil = vals.length ? Math.min(100, Math.round(vals.reduce((x, y) => x + y, 0) / vals.length)) : null;

    const heizt = a.hvac_action === "heating" || (ventil !== null && ventil > 0 && k.state !== "off");
    card.classList.toggle("heizt", heizt);

    card.innerHTML = `
      <div class="kopf">
        <span class="ico"><ha-icon icon="${esc(c.icon || "mdi:home-outline")}"></ha-icon></span>
        <span class="name">${esc(c.name || a.friendly_name)}</span>
      </div>
      <div class="mitte">
        <div class="ist">${isNaN(ist) ? "–" : ist.toLocaleString("de-DE", DE1)}<span class="einheit">°C</span></div>
        <div class="info">${info.map((z) => `<div>${esc(z)}</div>`).join("")}</div>
      </div>
      <div class="fuss">
        <span class="wert ${!isNaN(feuchte) && c.feuchte_max != null && feuchte > Number(c.feuchte_max) ? "warn" : ""}">${isNaN(feuchte) ? "" :
          `<ha-icon icon="mdi:water-percent"></ha-icon><span>${Math.round(feuchte)} %</span>`}</span>
        <span class="wert">${ventil === null ? "" :
          `<ha-icon icon="mdi:valve"></ha-icon><span>${ventil} %</span>`}</span>
      </div>
      <div class="bar ${ventil === null ? "leer" : ""}">
        <div class="fill ${ventil ? "" : "zu"}" style="width:${ventil ?? 0}%"></div>
      </div>`;
  }
}

/* ------------------------------------------------------------------ */
/*  View-Strategie                                                     */
/* ------------------------------------------------------------------ */
const FLOOR_ICONS = { "-1": "mdi:home-floor-negative-1", 0: "mdi:home-floor-0", 1: "mdi:home-floor-1",
                      2: "mdi:home-floor-2", 3: "mdi:home-floor-3" };
const SKIP_CLASSES = ["battery", "humidity", "temperature", "signal_strength", "voltage", "power", "energy"];
const VENTIL_DOMAINS = ["sensor.", "number.", "valve."];

class HomematicViewStrategy extends HTMLElement {
  static async generate(config, hass) {
    const opt = {
      ventil_muster: "ventil|valve|level",  // Regex für Ventil-Entitäten (ID oder Name)
      spalten: 6,                           // 6 = 2 Kacheln/Zeile, 4 = 3 Kacheln/Zeile
      max_spalten: 3,
      ausschliessen: [],                    // Bereich-IDs ausblenden
      raeume: {},                           // manuelle Zuordnung je Bereich-ID
      debug: false,
      ...config,
    };
    const re = new RegExp(opt.ventil_muster, "i");

    const floors = hass.floors
      ? Object.values(hass.floors)
      : await hass.callWS({ type: "config/floor_registry/list" });
    const areas = Object.values(hass.areas || {}).sort((a, b) => a.name.localeCompare(b.name, "de"));

    // alle Entitäten je Bereich (eigene Zuordnung oder über das Gerät)
    const byArea = {};
    for (const e of Object.values(hass.entities || {})) {
      if (!hass.states[e.entity_id]) continue;
      const area = e.area_id || hass.devices?.[e.device_id]?.area_id;
      if (area) (byArea[area] ||= []).push(e);
    }

    const attr = (id) => hass.states[id]?.attributes || {};
    const debugZeilen = [];

    const roomCard = (area) => {
      if (opt.ausschliessen.includes(area.area_id)) return null;
      const ents = byArea[area.area_id] || [];
      const ov = opt.raeume[area.area_id] || {};
      const sichtbar = ents.filter((e) => !e.hidden).map((e) => e.entity_id);
      const alle = ents.map((e) => e.entity_id);

      const klima = ov.klima || sichtbar.find((id) => id.startsWith("climate."));
      if (!klima || !hass.states[klima]) {
        if (opt.debug) debugZeilen.push(`| ${area.name} | – | (kein Thermostat) | |`);
        return null;
      }

      // Ventile: auch ausgeblendete Entitäten berücksichtigen (Integrationen blenden diese oft aus)
      const ventile = ov.ventile || alle.filter((id) =>
        VENTIL_DOMAINS.some((d) => id.startsWith(d)) &&
        (re.test(id) || re.test(attr(id).friendly_name || "")) &&
        !SKIP_CLASSES.includes(attr(id).device_class));

      const kA = attr(klima);
      const feuchte = ov.feuchte ||
        (kA.current_humidity == null && kA.humidity == null
          ? sichtbar.find((id) => id.startsWith("sensor.") && attr(id).device_class === "humidity") || null
          : null);

      if (opt.debug) {
        const kandidaten = alle.filter((id) => VENTIL_DOMAINS.some((d) => id.startsWith(d)))
          .map((id) => `${id} = ${hass.states[id].state}${attr(id).unit_of_measurement || ""}`);
        debugZeilen.push(`| ${area.name} | ${klima} | ${ventile.join("<br>") || "**keine**"} | ` +
          `${kandidaten.join("<br>")} |`);
      }

      return {
        type: "custom:homematic-raum",
        klima,
        name: ov.name || area.name,
        icon: ov.icon || area.icon || "mdi:home-outline",
        temp: ov.temp || undefined,
        feuchte: feuchte || undefined,
        feuchte_max: ov.feuchte_max ?? opt.feuchte_max ?? undefined,
        ventile,
        spalten: opt.spalten,
        grid_options: { columns: opt.spalten, rows: 3 },
      };
    };

    const section = (title, icon, areaList) => {
      const cards = areaList.map(roomCard).filter(Boolean);
      return cards.length ? { type: "grid", cards: [{ type: "heading", heading: title, icon }, ...cards] } : null;
    };

    const sorted = [...floors].sort((a, b) => (b.level ?? -99) - (a.level ?? -99));   // oben → unten
    if (opt.etagen_aufsteigend) sorted.reverse();

    const sections = sorted.map((f) =>
      section(f.name, f.icon || FLOOR_ICONS[f.level] || "mdi:layers",
        areas.filter((a) => a.floor_id === f.floor_id)));
    sections.push(section("Weitere Räume", "mdi:home", areas.filter((a) => !a.floor_id)));

    if (opt.debug) {
      sections.push({
        type: "grid",
        column_span: opt.max_spalten,
        cards: [{
          type: "markdown",
          grid_options: { columns: "full" },
          content: `### Debug (Version ${VERSION})\nRegex: \`${opt.ventil_muster}\`\n\n` +
            "| Raum | Thermostat | erkannte Ventile | Kandidaten (sensor/number/valve) |\n|---|---|---|---|\n" +
            debugZeilen.join("\n"),
        }],
      });
    }

    return { type: "sections", max_columns: opt.max_spalten, sections: sections.filter(Boolean) };
  }
}

if (!customElements.get("homematic-raum")) customElements.define("homematic-raum", HomematicRaumCard);
if (!customElements.get("ll-strategy-view-homematic"))
  customElements.define("ll-strategy-view-homematic", HomematicViewStrategy);

window.customCards = window.customCards || [];
window.customCards.push({ type: "homematic-raum", name: "Homematic Raum", description: "Raumklima-Kachel" });
console.info(`%c HOMEMATIC-STRATEGY %c v${VERSION} `, "background:#03a9f4;color:#fff", "");
