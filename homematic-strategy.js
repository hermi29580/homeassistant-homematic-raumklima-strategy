/*
 * Homematic – automatische Raumklima-Ansicht für Home Assistant
 * Enthält: eigene Raumkarte (custom:homematic-raum) + View-Strategie (custom:homematic)
 * Keine weiteren Abhängigkeiten (button-card wird nicht mehr benötigt).
 *
 * Installation:
 *   1. Datei nach /config/www/homematic-strategy.js kopieren
 *   2. Einstellungen → Dashboards → ⋮ → Ressourcen:
 *        URL: /local/homematic-strategy.js?v=6.1   Typ: JavaScript-Modul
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

const VERSION = "6.1";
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
/*  Banner: Wetter, Vorhersage, Sonne, Heizungsübersicht               */
/* ------------------------------------------------------------------ */
const WETTER_ICONS = {
  "clear-night": "mdi:weather-night", cloudy: "mdi:weather-cloudy", exceptional: "mdi:alert-circle-outline",
  fog: "mdi:weather-fog", hail: "mdi:weather-hail", lightning: "mdi:weather-lightning",
  "lightning-rainy": "mdi:weather-lightning-rainy", partlycloudy: "mdi:weather-partly-cloudy",
  pouring: "mdi:weather-pouring", rainy: "mdi:weather-rainy", snowy: "mdi:weather-snowy",
  "snowy-rainy": "mdi:weather-snowy-rainy", sunny: "mdi:weather-sunny", windy: "mdi:weather-windy",
  "windy-variant": "mdi:weather-windy-variant",
};
const FC_BITS = { daily: 1, hourly: 2, twice_daily: 4 };

const BANNER_STYLE = `
  :host { display: block; }
  ha-card { box-sizing: border-box; padding: 14px 16px; display: flex; flex-direction: column; gap: 12px;
            container-type: inline-size; }
  .kopf { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .ico { flex: none; width: 32px; height: 32px; border-radius: 50%;
         display: flex; align-items: center; justify-content: center;
         background: rgba(var(--rgb-primary-color, 3, 169, 244), 0.15);
         color: var(--primary-color); --mdc-icon-size: 18px; }
  .name { flex: 1 1 auto; min-width: 0; font-size: 15px; font-weight: 500; color: var(--primary-text-color);
          white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .info { text-align: right; font-size: 11px; line-height: 14px; white-space: nowrap; color: var(--secondary-text-color); }
  .jetzt { display: grid; grid-template-columns: auto 1fr auto; grid-template-areas: "links fc sonne";
           align-items: center; gap: 8px 16px; cursor: pointer; }
  .jetzt[hidden] { display: none; }
  .links { grid-area: links; display: flex; align-items: center; gap: 12px; min-width: 0; }
  .wico { --mdc-icon-size: 40px; color: var(--primary-color); display: flex; }
  .temp { font-size: 32px; font-weight: 300; line-height: 1; color: var(--primary-text-color); white-space: nowrap; }
  .temp .einheit { font-size: 15px; vertical-align: top; margin-left: 2px; opacity: 0.6; }
  .zustand { font-size: 13px; color: var(--secondary-text-color); margin-top: 3px; white-space: nowrap; }
  .sonne { grid-area: sonne; display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--secondary-text-color); }
  .sonne div { display: flex; align-items: center; justify-content: flex-end; gap: 4px; line-height: 16px; white-space: nowrap; }
  .sonne ha-icon { --mdc-icon-size: 16px; display: flex; }
  .fc { grid-area: fc; display: flex; justify-content: center; gap: 18px; min-width: 0; }
  .fc[hidden] { display: none; }
  .tag { display: flex; flex-direction: column; align-items: center; gap: 2px; }
  .tag .t { font-size: 10px; line-height: 12px; color: var(--secondary-text-color); }
  .tag ha-icon { --mdc-icon-size: 18px; color: var(--secondary-text-color); display: flex; }
  .tag .w { font-size: 11px; line-height: 13px; color: var(--primary-text-color); white-space: nowrap; }
  .tag .w span { color: var(--secondary-text-color); }
  /* schmale Karte (Handy): Vorhersage in eigene Zeile darunter */
  @container (max-width: 520px) {
    .jetzt { grid-template-columns: 1fr auto; grid-template-areas: "links sonne" "fc fc"; }
    .fc { justify-content: space-between; gap: 4px; border-top: 1px solid var(--divider-color); padding-top: 8px; }
  }
`;

const zeit = (iso) => new Date(iso).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
const istHeute = (d) => new Date(d).toDateString() === new Date().toDateString();

class HomematicBannerCard extends HTMLElement {
  setConfig(config) {
    this._config = { titel: "Heizung", vorhersage: "daily", vorhersage_anzahl: 5, raeume: [], ...config };
    this._sig = null;
    this._stopSub();
    if (!this.shadowRoot) {
      this.attachShadow({ mode: "open" });
      this.shadowRoot.innerHTML = `<style>${BANNER_STYLE}</style>
        <ha-card>
          <div class="kopf"><span class="ico"><ha-icon></ha-icon></span><span class="name"></span><div class="info"></div></div>
          <div class="jetzt" hidden>
            <div class="links"><ha-icon class="wico"></ha-icon>
              <div><div class="temp"></div><div class="zustand"></div></div></div>
            <div class="fc" hidden></div>
            <div class="sonne"></div>
          </div>
        </ha-card>`;
      this.shadowRoot.querySelector(".jetzt").addEventListener("click", () => {
        if (!this._config.wetter) return;
        this.dispatchEvent(new CustomEvent("hass-more-info", {
          detail: { entityId: this._config.wetter }, bubbles: true, composed: true }));
      });
    }
    if (this._hass) { this._subscribe(); this._render(); }
  }

  set hass(hass) { this._hass = hass; this._subscribe(); this._render(); }
  connectedCallback() { this._subscribe(); }
  disconnectedCallback() { this._stopSub(); }
  getCardSize() { return 4; }
  getGridOptions() { return { columns: "full", rows: "auto" }; }

  _stopSub() {
    if (this._sub) this._sub.then((u) => u && u()).catch(() => {});
    this._sub = null;
    this._fc = null;
    this._subFehler = false;
  }

  // Vorhersage per WebSocket abonnieren (weather/subscribe_forecast)
  _subscribe() {
    const c = this._config, h = this._hass;
    if (this._sub || this._subFehler || !c?.wetter || !h?.connection || !this.isConnected) return;
    const st = h.states[c.wetter];
    if (!st) return;
    const sf = st.attributes.supported_features || 0;
    const typ = (sf & FC_BITS[c.vorhersage]) ? c.vorhersage
      : ["daily", "twice_daily", "hourly"].find((t) => sf & FC_BITS[t]);
    if (!typ) return;
    this._fcTyp = typ;
    this._sub = h.connection.subscribeMessage((ev) => {
      this._fc = ev.forecast || [];
      this._sig = null;
      this._render();
    }, { type: "weather/subscribe_forecast", entity_id: c.wetter, forecast_type: typ })
      .catch((err) => {
        console.warn("homematic-banner: Vorhersage nicht verfügbar", err);
        this._sub = null;
        this._subFehler = true;
        return null;
      });
  }

  _render() {
    const h = this._hass, c = this._config;
    if (!h || !c || !this.shadowRoot) return;
    const ids = [c.wetter, c.aussentemperatur, "sun.sun",
      ...c.raeume.flatMap((r) => [r.klima, ...(r.ventile || [])])].filter(Boolean);
    const sig = [...ids.map((id) => h.states[id]), this._fc, Math.floor(Date.now() / 60000)];
    if (this._sig && sig.every((s, i) => s === this._sig[i])) return;
    this._sig = sig;

    const $ = (q) => this.shadowRoot.querySelector(q);
    $(".ico ha-icon").setAttribute("icon", c.icon || "mdi:radiator");
    $(".name").textContent = c.titel;

    // Heizungsübersicht
    let heizen = 0, gesamt = 0, fSum = 0, fAnz = 0;
    for (const r of c.raeume) {
      const k = h.states[r.klima];
      if (!k) continue;
      gesamt++;
      const v = (r.ventile || []).map((id) => ventilProzent(h.states[id])).filter((x) => x !== null);
      if (k.attributes.hvac_action === "heating" || (k.state !== "off" && v.some((x) => x > 0))) heizen++;
      const fSt = r.feuchte && h.states[r.feuchte];
      const f = parseFloat(fSt ? fSt.state : (k.attributes.current_humidity ?? k.attributes.humidity));
      if (!isNaN(f)) { fSum += f; fAnz++; }
    }
    const info = [];
    if (gesamt) info.push(`${heizen} von ${gesamt} ${gesamt === 1 ? "Raum heizt" : "Räumen heizen"}`);
    if (fAnz) info.push(`Ø ${Math.round(fSum / fAnz)} % Luftfeuchte`);
    $(".info").innerHTML = info.map((z) => `<div>${esc(z)}</div>`).join("");

    // aktuelles Wetter
    const w = c.wetter && h.states[c.wetter];
    const aSt = c.aussentemperatur && h.states[c.aussentemperatur];
    const t = parseFloat(aSt ? aSt.state : w?.attributes?.temperature);
    const sun = h.states["sun.sun"];
    $(".jetzt").hidden = !w && !aSt && !sun;
    $(".wico").setAttribute("icon", WETTER_ICONS[w?.state] || "mdi:thermometer");
    $(".temp").innerHTML = isNaN(t) ? "–" : t.toLocaleString("de-DE", DE1) + '<span class="einheit">°C</span>';
    $(".zustand").textContent = w ? (h.formatEntityState ? h.formatEntityState(w) : w.state) : "Außen";

    // Sonnenauf- und -untergang, in zeitlicher Reihenfolge
    const s = [];
    if (sun?.attributes?.next_rising) s.push({ t: sun.attributes.next_rising, icon: "mdi:weather-sunset-up" });
    if (sun?.attributes?.next_setting) s.push({ t: sun.attributes.next_setting, icon: "mdi:weather-sunset-down" });
    s.sort((a, b) => new Date(a.t) - new Date(b.t));
    $(".sonne").innerHTML = s.map((x) =>
      `<div><ha-icon icon="${x.icon}"></ha-icon><span>${istHeute(x.t) ? "" : "morgen "}${zeit(x.t)}</span></div>`).join("");

    // Vorhersage
    const fc = (this._fc || []).slice(0, Number(c.vorhersage_anzahl) || 5);
    $(".fc").hidden = !fc.length;
    $(".fc").innerHTML = fc.map((f, i) => {
      let label;
      if (this._fcTyp === "hourly") label = new Date(f.datetime).getHours() + " Uhr";
      else if (this._fcTyp === "twice_daily")
        label = new Date(f.datetime).toLocaleDateString("de-DE", { weekday: "short" }).replace(".", "") +
          (f.is_daytime === false ? " Nacht" : "");
      else label = i === 0 && istHeute(f.datetime) ? "Heute"
        : new Date(f.datetime).toLocaleDateString("de-DE", { weekday: "short" }).replace(".", "");
      const hi = f.temperature != null ? Math.round(f.temperature) + "°" : "";
      const lo = f.templow != null ? ` <span>${Math.round(f.templow)}°</span>` : "";
      return `<div class="tag"><span class="t">${esc(label)}</span>
        <ha-icon icon="${WETTER_ICONS[f.condition] || "mdi:weather-cloudy"}"></ha-icon>
        <span class="w">${hi}${lo}</span></div>`;
    }).join("");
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
      banner: true,                         // Wetter-/Übersichtskarte oben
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

    if (opt.banner !== false) {
      const raeume = sections.filter(Boolean).flatMap((s) => s.cards)
        .filter((k) => k.type === "custom:homematic-raum")
        .map((k) => ({ klima: k.klima, ventile: k.ventile, feuchte: k.feuchte }));
      const wetterIds = Object.keys(hass.states).filter((id) => id.startsWith("weather."));
      const wetter = opt.wetter || wetterIds.find((id) => /home/.test(id)) || wetterIds[0];
      const banner = {
        type: "custom:homematic-banner",
        titel: opt.titel ?? opt.title ?? "Heizung",
        raeume,
        grid_options: { columns: "full" },
      };
      if (wetter) banner.wetter = wetter;
      if (opt.aussentemperatur) banner.aussentemperatur = opt.aussentemperatur;
      if (opt.vorhersage) banner.vorhersage = opt.vorhersage;
      if (opt.vorhersage_anzahl) banner.vorhersage_anzahl = opt.vorhersage_anzahl;
      sections.unshift({ type: "grid", column_span: opt.max_spalten, cards: [banner] });
    }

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
if (!customElements.get("homematic-banner")) customElements.define("homematic-banner", HomematicBannerCard);
if (!customElements.get("ll-strategy-view-homematic"))
  customElements.define("ll-strategy-view-homematic", HomematicViewStrategy);

window.customCards = window.customCards || [];
window.customCards.push(
  { type: "homematic-raum", name: "Homematic Raum", description: "Raumklima-Kachel" },
  { type: "homematic-banner", name: "Homematic Banner", description: "Wetter, Vorhersage, Sonne und Heizungsübersicht" });
console.info(`%c HOMEMATIC-STRATEGY %c v${VERSION} `, "background:#03a9f4;color:#fff", "");
