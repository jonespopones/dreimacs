# Dreimacs ▲

Eine Chrome-Erweiterung, die aus jedem Trymacs-Video ein **Dreimacs**-Video macht: Sein Gesicht wird live ins Dreieck gequetscht – direkt im YouTube-Player, während das Video läuft.

📺 **Hier im Short siehst du, wie das aussieht:** [https://www.youtube.com/shorts/z-DUi3sC7EE](https://www.youtube.com/shorts/z-DUi3sC7EE)

> Fan-Joke aus der Community. Kein offizielles Projekt von Trymacs, nicht mit ihm oder YouTube verbunden.

---

## Installieren (ca. 1 Minute)

Funktioniert in **Chrome, Edge, Brave, Opera und Arc** – auf **Windows und Mac**.

1. Rechts unter **Releases** die Datei `dreimacs.zip` herunterladen.
2. Die ZIP **entpacken** (Rechtsklick → „Alle extrahieren“ bzw. Doppelklick auf dem Mac).
3. In der Adresszeile `chrome://extensions` öffnen.
4. Oben rechts den **Entwicklermodus** einschalten.
5. **„Entpackte Erweiterung laden“** klicken und den Ordner `dreimacs` auswählen.
6. Ein Trymacs-Video öffnen. Oben erscheint kurz **„▲ Dreimacs aktiv“**.

⚠️ Den entpackten Ordner danach **nicht löschen oder verschieben** – Chrome lädt die Erweiterung direkt aus diesem Ordner.

---

## Benutzen

Ein Klick auf das ▲-Icon oben rechts im Browser öffnet einen Regler zwischen **Trymacs** und **Dreimacs ▲**. Mehr Einstellungen gibt es nicht.

Die Erweiterung wird automatisch aktiv, wenn im Titel, Kanal oder in der Beschreibung „Trymacs“ vorkommt – also auch bei Clip-Kanälen. Bei allen anderen Videos passiert nichts.

**Was erkannt wird:**
- Facecam **rechts unten** (der Normalfall)
- Facecam **links unten** (wird nach ein paar Sekunden gefunden, wenn rechts nichts ist)
- **Fullcam** und Stellen, an denen der Cutter auf sein Gesicht zoomt

Ist er einmal gefunden, bleibt das Dreieck auf ihm – auch wenn er den Kopf dreht oder die Hand vors Gesicht hält. Bei einem Schnitt sucht es ihn neu. Spielfiguren werden ignoriert.

---

## Datenschutz

- Die Gesichtserkennung ([MediaPipe](https://developers.google.com/mediapipe) von Google) läuft **komplett lokal** im Browser.
- **Kein Bild und keine Daten verlassen deinen Rechner.** Die Erweiterung hat keinen Internetzugriff und sammelt nichts.
- Sie erkennt nur, *wo* im Bild ein Gesicht ist – nicht, *wer* es ist. Ob es ein Trymacs-Video ist, entscheidet nur der Titel- und Kanaltext.
- Berechtigungen: nur `youtube.com` und ein lokaler Speicher für die An/Aus-Einstellung.

Der komplette Code liegt hier im Repository – schau gern selbst rein.

---

## Leistung

- **Kein Trymacs-Video offen:** Dreimacs schaut nur einmal pro Sekunde auf Titel und Kanal – das merkst du nicht. Keine Gesichtserkennung, keine Grafikkarte. In Tabs im Hintergrund passiert gar nichts.
- **Trymacs-Video läuft:** Die Gesichtserkennung schaut ca. 10× pro Sekunde auf einen kleinen Ausschnitt um sein Gesicht. Auf aktuellen Rechnern ist das kaum spürbar, auf sehr alten Laptops kann der Lüfter etwas mehr arbeiten.
- **Video pausiert:** Die Erkennung stoppt, das Dreieck wird höchstens einmal pro Sekunde neu gezeichnet.
- **Nach dem Video:** Die Gesichtserkennung wird nach 30 Sekunden komplett aus dem Speicher entfernt.

Wenn's dich stört: Im Popup auf **Trymacs** schalten – dann ist Dreimacs komplett aus.

---

## Probleme?

| Problem | Lösung |
| --- | --- |
| Popup zeigt „Video kann nicht geladen werden“ | Auf **„Seite neu laden“** im Popup klicken |
| Dreieck erscheint nicht | Prüfen, ob im Popup **Dreimacs ▲** ausgewählt ist, dann Seite neu laden |
| Chrome zeigt einen Hinweis zu Entwickler-Erweiterungen | Normal bei Erweiterungen außerhalb des Chrome Web Store – einfach schließen |
| Erweiterung ist plötzlich weg | Der entpackte Ordner wurde gelöscht oder verschoben – neu laden (Schritt 5) |

⚠️ Lade Dreimacs **nur über diesen Link** herunter. Kopien von anderen Seiten können verändert sein.

---


Gesichtserkennung: Google MediaPipe – Lizenzhinweise in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
