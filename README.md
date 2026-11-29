# Homematic Raumklima für Home Assistant

Automatische Raumklima-Ansicht für Homematic (IP): eine Kachel pro Bereich, nach Etagen sortiert.
Funktioniert mit Wandthermostaten und Fußbodenheizungscontroller ebenso wie mit Heizkörperthermostaten.

Jede Kachel zeigt:

- Bereichssymbol (in Primärfarbe) und Raumname
- Ist-Temperatur, groß
- Zustand, Voreinstellung und Soll-Temperatur, klein und rechts
- Luftfeuchtigkeit, optional rot über einem Grenzwert
- Ventilöffnung in % mit Balken; bei mehreren Ventilen der Mittelwert

Ein Tippen auf die Kachel öffnet die Klimasteuerung des Raums. Weitere Abhängigkeiten gibt es nicht.

Darüber steht eine Bannerkarte mit

- aktuellem Wetter und Außentemperatur
- Vorhersage für die nächsten Tage (oder Stunden)
- Sonnenauf- und Sonnenuntergang
- Übersicht: wie viele Räume gerade heizen und die durchschnittliche Luftfeuchtigkeit

Ein Tippen auf das Wetter öffnet die Wetterdetails.

![Beispiel: Heizungsansicht mit Bannerkarte und vier Etagen](https://raw.githubusercontent.com/hermi29580/homeassistant-homematic-raumklima-strategy/main/docs/screenshot.png)

Der orange Rand und der orange Balken zeigen Räume, in denen gerade geheizt wird.

## Installation

### Über HACS (benutzerdefiniertes Repository)

1. HACS → ⋮ → **Benutzerdefinierte Repositories**
2. Diese Repository-URL eintragen, Typ **Dashboard**
3. „Homematic Raumklima“ herunterladen und die Seite neu laden

### Manuell

1. `homematic-strategy.js` nach `/config/www/` kopieren
2. Einstellungen → Dashboards → ⋮ → **Ressourcen** → hinzufügen:
   `/local/homematic-strategy.js?v=6`, Typ **JavaScript-Modul**

## Verwendung

Im Raw-Konfigurationseditor des Dashboards:

```yaml
views:
  - title: Heizung
    path: homematic
    icon: mdi:radiator
    strategy:
      type: custom:homematic
```

### Empfohlene Konfiguration für Homematic(IP) Local

Bei der Integration *Homematic(IP) Local* enthalten die Namen der Ventil-Entitäten meist **„Heizen“**
(Heizkörperthermostate) bzw. **„Heizkreislauf“** (Kanäle des Fußbodenheizungscontrollers).
Dafür passt dieses Muster:

```yaml
    strategy:
      type: custom:homematic
      ventil_muster: heizen|heizkreislauf
      feuchte_max: 60
```

Der Vergleich ignoriert Groß- und Kleinschreibung und prüft Entity-ID und Anzeigename.
Prüfe mit `debug: true`, ob in jedem Raum die richtigen Ventile erkannt werden.

### Bannerkarte

Die Bannerkarte nimmt automatisch die erste `weather.*`-Entität (bevorzugt eine mit „home“ im Namen,
z. B. `weather.forecast_home` von Met.no). Hast du einen eigenen Außenfühler, zeigt die Karte dessen Wert:

```yaml
    strategy:
      type: custom:homematic
      wetter: weather.forecast_home
      aussentemperatur: sensor.aussen_temperatur
      vorhersage: daily          # daily, hourly oder twice_daily
      vorhersage_anzahl: 5
```

Sonnenauf- und -untergang kommen aus `sun.sun`. Mit `banner: false` blendest du die Karte aus.

## Optionen

| Option | Standard | Beschreibung |
|---|---|---|
| `ventil_muster` | `ventil\|valve\|level` | Regex für Ventil-Entitäten (geprüft gegen Entity-ID und Name) |
| `feuchte_max` | – | Luftfeuchtigkeit darüber wird rot angezeigt |
| `spalten` | `6` | Breite der Kacheln: `6` heißt 2 pro Zeile, `4` heißt 3 pro Zeile |
| `max_spalten` | `3` | Maximale Anzahl der Abschnitte nebeneinander |
| `etagen_aufsteigend` | `false` | `true` sortiert die Etagen von unten nach oben |
| `ausschliessen` | `[]` | Bereich-IDs, die nicht angezeigt werden |
| `raeume` | `{}` | Manuelle Zuordnung je Bereich-ID (siehe unten) |
| `banner` | `true` | Bannerkarte mit Wetter, Vorhersage, Sonne und Übersicht |
| `titel` | `Heizung` | Titel der Bannerkarte |
| `wetter` | automatisch | Wetter-Entität für Banner und Vorhersage |
| `aussentemperatur` | – | Eigener Außentemperatursensor statt der Temperatur der Wetter-Entität |
| `vorhersage` | `daily` | Art der Vorhersage: `daily`, `hourly` oder `twice_daily` |
| `vorhersage_anzahl` | `5` | Anzahl der Vorhersage-Einträge |
| `debug` | `false` | Zeigt eine Tabelle mit den erkannten Entitäten je Raum |

### Manuelle Zuordnung je Raum

```yaml
strategy:
  type: custom:homematic
  feuchte_max: 60
  ausschliessen: [garage]
  raeume:
    bad:
      klima: climate.bad_wandthermostat
      ventile: [sensor.fal_og_kanal_2_level]
      feuchte: sensor.bad_luftfeuchtigkeit
      temp: sensor.bad_temperatur
      feuchte_max: 70
      name: Badezimmer
      icon: mdi:shower
```

Die Bereich-ID (z. B. `bad`) steht in der URL, wenn du den Bereich öffnest.

## So werden die Entitäten zugeordnet

- **Thermostat:** die erste climate-Entität im Bereich. Ausgeblendete Entitäten werden übersprungen.
- **Temperatur und Feuchte:** aus den Attributen des Thermostats. Fehlt dort die Feuchte, wird ein Feuchtesensor aus demselben Bereich genommen.
- **Ventile:** `sensor.`-, `number.`- und `valve.`-Entitäten im Bereich, auf die `ventil_muster` passt. Ausgeblendete Entitäten zählen hier mit.
- **Fußbodenheizung:** Weise die Kanal-Entitäten des Fußbodenheizungscontrollers dem jeweiligen Raum zu. Das Gerät selbst kann in einem anderen Bereich bleiben, z. B. im Technikraum.

## Lizenz

MIT
